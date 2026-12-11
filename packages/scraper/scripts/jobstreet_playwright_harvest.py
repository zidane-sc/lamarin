#!/usr/bin/env python3
"""Playwright-stealth JobStreet Indonesia harvester for @lamarin/scraper.

Outputs strict JSON on stdout:
{
  "status": "success" | "partial" | "failed",
  "warnings": [...],
  "errorSummary": string | null,
  "jobs": [...]
}
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import re
import sys
from typing import Any
from urllib.parse import quote_plus

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

MAX_PER_COMPANY = 8
MAX_SEARCH_CONSECUTIVE_CHALLENGES = 2
DETAIL_CONCURRENCY = 3

WHITE_COLLAR_QUERIES = [
    "",
    "software engineer",
    "backend developer",
    "frontend developer",
    "fullstack",
    "data analyst",
    "ui ux designer",
    "product manager",
    "digital marketing",
    "accounting",
    "finance",
    "human resources",
    "devops",
]

CHALLENGE_TITLE_KEYWORDS = (
    "just a moment",
    "attention required",
    "verify you are human",
    "security check",
    "access denied",
    "cloudflare",
    "blocked",
)

OUT_OF_SCOPE_TITLE_REGEX = re.compile(
    r"\b(?:driver|sopir|supir|kurir|courier|ojek|cleaning\s+service|office\s+boy|office\s+girl|"
    r"satpam|security\s+guard|housekeeping|room\s+boy|waiter|waitress|pramusaji|bartender|barista|"
    r"koki|cook|chef\s+de|tukang|kuli|buruh|helpers?\s+gudang|porter|steward|kasir\s+toko|spg|spb|"
    r"merchandiser\s+lapangan|collector\s+lapangan|debt\s+collector|montir|mekanik\s+motor|"
    r"teknisi\s+ac|cuci\s+mobil|laundry)\b",
    re.IGNORECASE,
)

FOREIGN_LOCATION_REGEX = re.compile(
    r"\b(?:singapore|singapura|malaysia|kuala\s+lumpur|penang|johor|philippines|manila|"
    r"thailand|bangkok|vietnam|ho\s+chi\s+minh|australia|sydney|melbourne|japan|tokyo|"
    r"united\s+states|united\s+kingdom|india|bengaluru|china)\b",
    re.IGNORECASE,
)


def log_err(msg: str) -> None:
    sys.stderr.write(f"[jobstreet-harvest] {msg}\n")


async def apply_stealth(page: Any) -> None:
    try:
        from playwright_stealth import Stealth

        await Stealth().apply_stealth_async(page)
    except ImportError:
        from playwright_stealth import stealth_async  # type: ignore

        await stealth_async(page)


async def is_challenge_page(page: Any) -> str | None:
    try:
        title = (await page.title() or "").strip().lower()
    except Exception:
        return "Unable to inspect page title"

    for kw in CHALLENGE_TITLE_KEYWORDS:
        if kw in title:
            return f"Anti-bot/CAPTCHA challenge detected (title={title!r})"
    return None


SEARCH_EXTRACT_JS = """() => {
  const redux = window.SEEK_REDUX_DATA || {};
  const list = redux?.results?.results?.jobs;
  if (Array.isArray(list) && list.length > 0) {
    return { source: "redux", jobs: list };
  }
  const cards = Array.from(document.querySelectorAll('article[data-card-type="JobCard"]'));
  const fallback = cards.map((card) => {
    const titleEl = card.querySelector('a[data-automation="jobTitle"]');
    const companyEl = card.querySelector('a[data-automation="jobCompany"]');
    const locEl = card.querySelector('a[data-automation="jobLocation"]');
    const salaryEl = card.querySelector('span[data-automation="jobSalary"]');
    const href = titleEl ? titleEl.getAttribute('href') : null;
    const jobIdMatch = href ? href.match(/\\/job\\/(\\d+)/) : null;
    return {
      id: card.getAttribute('data-job-id') || (jobIdMatch ? jobIdMatch[1] : null),
      title: titleEl ? titleEl.textContent?.trim() : null,
      companyName: companyEl ? companyEl.textContent?.trim() : null,
      locations: locEl ? [{ countryCode: "ID", label: locEl.textContent?.trim() }] : [],
      salaryLabel: salaryEl ? salaryEl.textContent?.trim() : "",
      workTypes: [],
      workArrangements: { data: [] },
      classifications: [],
      bulletPoints: [],
      teaser: "",
      isFeatured: false,
      listingDate: null,
    };
  });
  return { source: "dom", jobs: fallback };
}"""


DETAIL_EXTRACT_JS = """() => {
  const descEl = document.querySelector('[data-automation="jobAdDetails"]');
  const logoEl =
    document.querySelector('[data-automation="company logo"] img') ||
    document.querySelector('img[data-automation="company-logo"]');
  const titleEl = document.querySelector('[data-automation="job-detail-title"]');
  const companyEl = document.querySelector('[data-automation="advertiser-name"]');
  const workTypeEl = document.querySelector('[data-automation="job-detail-work-type"]');
  const salaryEl = document.querySelector('[data-automation="job-detail-salary"]');
  const descText = descEl ? descEl.innerText.trim() : "";
  return {
    title: titleEl ? titleEl.textContent?.trim() : null,
    companyName: companyEl ? companyEl.textContent?.trim() : null,
    workTypeText: workTypeEl ? workTypeEl.textContent?.trim() : null,
    salaryText: salaryEl ? salaryEl.textContent?.trim() : null,
    companyLogoUrl: logoEl ? logoEl.getAttribute('src') : null,
    descriptionRaw: descText,
  };
}"""


def normalize_locations(raw_locs: Any) -> tuple[str | None, bool]:
    if not isinstance(raw_locs, list) or not raw_locs:
        return None, True

    labels: list[str] = []
    has_id_country = False
    for loc in raw_locs:
        if not isinstance(loc, dict):
            continue
        country = str(loc.get("countryCode") or "").strip().upper()
        if country == "ID":
            has_id_country = True
        elif country and country not in ("", "ID"):
            return None, False

        label = str(loc.get("label") or "").strip()
        if not label and isinstance(loc.get("seoHierarchy"), list):
            parts = [
                str(node.get("contextualName") or "").strip()
                for node in loc["seoHierarchy"]
                if isinstance(node, dict) and node.get("contextualName")
            ]
            label = ", ".join(parts[:2])
        if label:
            labels.append(label)

    location_raw = ", ".join(dict.fromkeys(labels)) if labels else None
    if location_raw and FOREIGN_LOCATION_REGEX.search(location_raw):
        return location_raw, False
    return location_raw, (has_id_country or not raw_locs)


def extract_arrangements(raw: Any) -> str | None:
    if not isinstance(raw, dict):
        return None
    data = raw.get("data")
    if not isinstance(data, list):
        return None
    labels: list[str] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        lbl = item.get("label")
        if isinstance(lbl, dict):
            text = str(lbl.get("text") or "").strip()
            if text:
                labels.append(text)
        elif isinstance(lbl, str) and lbl.strip():
            labels.append(lbl.strip())
    return ", ".join(labels) if labels else None


def extract_classifications(raw: Any) -> str | None:
    if not isinstance(raw, list):
        return None
    parts: list[str] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        cls = entry.get("classification")
        sub = entry.get("subclassification")
        if isinstance(cls, dict) and cls.get("description"):
            parts.append(str(cls["description"]).strip())
        if isinstance(sub, dict) and sub.get("description"):
            parts.append(str(sub["description"]).strip())
    return " / ".join(dict.fromkeys(parts)) if parts else None


async def fetch_detail_batch(
    context: Any,
    candidates: list[dict[str, Any]],
    warnings: list[str],
) -> list[dict[str, Any]]:
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    for item in candidates:
        queue.put_nowait(item)

    enriched: list[dict[str, Any]] = []
    challenge_hits = 0
    stop_details = False
    lock = asyncio.Lock()

    async def worker() -> None:
        nonlocal challenge_hits, stop_details
        page = await context.new_page()
        await apply_stealth(page)
        try:
            while not queue.empty():
                async with lock:
                    if stop_details:
                        return
                try:
                    item = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return

                job_url = item["sourceUrl"]
                desc = ""
                logo_url = None
                detail_salary = None
                detail_work_type = None

                try:
                    await page.goto(job_url, wait_until="domcontentloaded", timeout=25000)
                    await asyncio.sleep(random.uniform(0.45, 0.95))
                    challenge = await is_challenge_page(page)
                    if challenge:
                        async with lock:
                            challenge_hits += 1
                            warnings.append(f"JobStreet detail challenge on {item['externalId']}: {challenge}")
                            if challenge_hits >= 2:
                                stop_details = True
                        continue

                    try:
                        await page.wait_for_selector('[data-automation="jobAdDetails"]', timeout=9000)
                    except Exception:
                        pass

                    extracted = await page.evaluate(DETAIL_EXTRACT_JS)
                    if isinstance(extracted, dict):
                        desc = str(extracted.get("descriptionRaw") or "").strip()
                        raw_logo = extracted.get("companyLogoUrl")
                        if isinstance(raw_logo, str) and raw_logo.startswith(("http://", "https://")):
                            logo_url = raw_logo.strip()
                        detail_salary = extracted.get("salaryText")
                        detail_work_type = extracted.get("workTypeText")
                except Exception as exc:
                    warnings.append(f"JobStreet detail fetch failed for {item['externalId']}: {str(exc)[:120]}")

                if len(desc) < 40:
                    fallback_parts = [
                        *(item.get("bulletPoints") or []),
                        str(item.get("teaser") or "").strip(),
                    ]
                    desc = "\n".join([p for p in fallback_parts if p]).strip()

                if len(desc) < 40:
                    continue

                item_out = {
                    "externalId": item["externalId"],
                    "sourceUrl": job_url,
                    "title": item["title"],
                    "companyName": item["companyName"],
                    "companyLogoUrl": logo_url,
                    "locationRaw": item["locationRaw"],
                    "salaryText": detail_salary or item.get("salaryText"),
                    "workTypeText": detail_work_type or item.get("workTypeText"),
                    "workModeHint": item.get("workModeHint"),
                    "categoryHint": item.get("categoryHint"),
                    "descriptionRaw": desc,
                    "postedAt": item.get("postedAt"),
                    "isFeatured": bool(item.get("isFeatured", False)),
                }
                async with lock:
                    enriched.append(item_out)
        finally:
            await page.close()

    worker_count = min(DETAIL_CONCURRENCY, max(1, len(candidates)))
    await asyncio.gather(*(worker() for _ in range(worker_count)))
    return enriched


async def run_harvest(limit: int, headless: bool) -> dict[str, Any]:
    from playwright.async_api import async_playwright

    warnings: list[str] = []
    seen_ids: set[str] = set()
    company_counts: dict[str, int] = {}
    candidates: list[dict[str, Any]] = []
    saw_search_ok = False
    challenge_error: str | None = None
    consecutive_challenges = 0

    max_pages_per_query = 2 if limit > 120 else 1

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=headless,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
            ],
        )
        context = await browser.new_context(
            viewport={"width": 1366, "height": 768},
            locale="id-ID",
            timezone_id="Asia/Jakarta",
            user_agent=DEFAULT_USER_AGENT,
        )
        page = await context.new_page()
        await apply_stealth(page)

        try:
            for query in WHITE_COLLAR_QUERIES:
                if len(candidates) >= limit or consecutive_challenges >= MAX_SEARCH_CONSECUTIVE_CHALLENGES:
                    break

                pages_for_this = 3 if (query == "" and limit > 150) else max_pages_per_query
                for page_num in range(1, pages_for_this + 1):
                    if len(candidates) >= limit:
                        break

                    if query:
                        search_url = (
                            f"https://id.jobstreet.com/id/jobs?keywords={quote_plus(query)}"
                            f"&sortmode=ListedDate&page={page_num}"
                        )
                    else:
                        search_url = (
                            f"https://id.jobstreet.com/id/jobs?sortmode=ListedDate&page={page_num}"
                        )

                    try:
                        await page.goto(search_url, wait_until="domcontentloaded", timeout=30000)
                        await asyncio.sleep(random.uniform(1.0, 2.0))
                        challenge = await is_challenge_page(page)
                        if challenge:
                            consecutive_challenges += 1
                            challenge_error = challenge
                            warnings.append(f"JobStreet search blocked ({query or 'latest'} p{page_num}): {challenge}")
                            if consecutive_challenges >= MAX_SEARCH_CONSECUTIVE_CHALLENGES:
                                break
                            continue

                        try:
                            await page.wait_for_selector('article[data-card-type="JobCard"]', timeout=12000)
                        except Exception:
                            warnings.append(f"JobStreet search yielded no cards ({query or 'latest'} p{page_num})")
                            break

                        consecutive_challenges = 0
                        saw_search_ok = True
                        payload = await page.evaluate(SEARCH_EXTRACT_JS)
                        raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []

                        if not raw_jobs:
                            break

                        for raw in raw_jobs:
                            if len(candidates) >= limit:
                                break
                            if not isinstance(raw, dict):
                                continue

                            ext_id = str(raw.get("id") or "").strip()
                            title = str(raw.get("title") or "").strip()
                            company_name = str(
                                raw.get("companyName")
                                or (raw.get("advertiser") or {}).get("description")
                                or ""
                            ).strip()
                            if not ext_id or not title or not company_name or ext_id in seen_ids:
                                continue

                            if OUT_OF_SCOPE_TITLE_REGEX.search(title):
                                continue

                            loc_raw, is_id = normalize_locations(raw.get("locations"))
                            if not is_id:
                                continue

                            company_key = company_name.lower()
                            cnt = company_counts.get(company_key, 0)
                            if cnt >= MAX_PER_COMPANY:
                                continue

                            seen_ids.add(ext_id)
                            company_counts[company_key] = cnt + 1

                            work_types = raw.get("workTypes")
                            work_type_text = (
                                ", ".join(str(x).strip() for x in work_types if x)
                                if isinstance(work_types, list)
                                else None
                            )
                            candidates.append(
                                {
                                    "externalId": ext_id,
                                    "sourceUrl": f"https://id.jobstreet.com/id/job/{ext_id}",
                                    "title": title,
                                    "companyName": company_name,
                                    "locationRaw": loc_raw or "Indonesia",
                                    "salaryText": str(raw.get("salaryLabel") or "").strip() or None,
                                    "workTypeText": work_type_text or None,
                                    "workModeHint": extract_arrangements(raw.get("workArrangements")),
                                    "categoryHint": extract_classifications(raw.get("classifications")),
                                    "bulletPoints": [
                                        str(b).strip()
                                        for b in (raw.get("bulletPoints") or [])
                                        if isinstance(b, str) and b.strip()
                                    ],
                                    "teaser": str(raw.get("teaser") or "").strip(),
                                    "postedAt": str(raw.get("listingDate") or "").strip() or None,
                                    "isFeatured": bool(raw.get("isFeatured", False)),
                                }
                            )
                    except Exception as exc:
                        warnings.append(
                            f"JobStreet search error ({query or 'latest'} p{page_num}): {str(exc)[:140]}"
                        )
        finally:
            await page.close()

        jobs: list[dict[str, Any]] = []
        if candidates:
            jobs = await fetch_detail_batch(context, candidates, warnings)

        await browser.close()

    if not saw_search_ok and not jobs:
        return {
            "status": "failed",
            "warnings": warnings[:30],
            "errorSummary": challenge_error or "JobStreet search did not return any job cards",
            "jobs": [],
        }

    status = "success" if not challenge_error else ("partial" if jobs else "failed")
    return {
        "status": status,
        "warnings": warnings[:30],
        "errorSummary": challenge_error if status != "success" else None,
        "jobs": jobs,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Harvest JobStreet Indonesia jobs via Playwright Stealth")
    parser.add_argument("--limit", type=int, default=300)
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()

    limit = max(1, min(args.limit, 500))
    try:
        result = asyncio.run(run_harvest(limit=limit, headless=not args.headed))
    except Exception as exc:
        log_err(f"Fatal error: {exc}")
        result = {
            "status": "failed",
            "warnings": [str(exc)[:300]],
            "errorSummary": str(exc)[:300],
            "jobs": [],
        }

    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
