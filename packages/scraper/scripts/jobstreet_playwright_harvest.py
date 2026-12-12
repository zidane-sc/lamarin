#!/usr/bin/env python3
"""Playwright-stealth JobStreet Indonesia harvester for @lamarin/scraper.

Aligned with LamarIn's cross-portal query coverage (intern/entry-level priority,
white-collar roles, major Indonesian cities, remote, and latest general pages)
using in-browser authenticated fetch + DOMParser for high-volume extraction.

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
import random
import re
import sys
from typing import Any
from urllib.parse import quote_plus

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

MAX_PER_COMPANY = 12
MAX_SEARCH_CONSECUTIVE_CHALLENGES = 3
DETAIL_BATCH_SIZE = 2

INTERN_QUERIES = [
    "magang",
    "intern",
    "internship",
    "pkl",
]

ENTRY_QUERIES = [
    "fresh graduate",
    "junior",
    "management trainee",
    "entry level",
]

WHITE_COLLAR_ROLE_QUERIES = [
    "software engineer",
    "software developer",
    "frontend",
    "backend",
    "fullstack",
    "mobile developer",
    "qa engineer",
    "devops",
    "data analyst",
    "data science",
    "ui ux designer",
    "graphic design",
    "digital marketing",
    "social media",
    "content writer",
    "product manager",
    "project manager",
    "accounting",
    "finance",
    "tax",
    "audit",
    "desk collector",
    "desk collection",
    "telecollector",
    "human resources",
    "recruitment",
    "operations",
    "business development",
    "sales",
    "admin",
]

CITY_AND_MODE_QUERIES = [
    "jakarta",
    "bandung",
    "surabaya",
    "yogyakarta",
    "bali",
    "medan",
    "tangerang",
    "bekasi",
    "remote",
]

CHALLENGE_TITLE_KEYWORDS = (
    "just a moment",
    "tunggu sebentar",
    "checking your browser",
    "attention required",
    "verify you are human",
    "security check",
    "access denied",
    "cloudflare",
    "cf-browser-verification",
    "__cf_chl_",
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


async def is_challenge_page(page: Any, status_code: int | None = None) -> str | None:
    try:
        title = (await page.title() or "").strip().lower()
    except Exception:
        title = ""

    for kw in CHALLENGE_TITLE_KEYWORDS:
        if kw in title:
            status_hint = f"status={status_code}, " if status_code else ""
            return f"Anti-bot/CAPTCHA challenge detected ({status_hint}title={title!r})"
    if status_code in (403, 429, 503):
        return f"Anti-bot/CAPTCHA challenge detected (HTTP {status_code}, title={title!r})"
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
    const teaserEl = card.querySelector('[data-automation="jobShortDescription"], [data-testid="job-card-teaser"]');
    const bullets = Array.from(card.querySelectorAll('ul li')).map((li) => (li.textContent || "").trim()).filter(Boolean);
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
      bulletPoints: bullets,
      teaser: teaserEl ? (teaserEl.textContent || "").trim() : "",
      isFeatured: false,
      listingDate: null,
    };
  });
  return { source: "dom", jobs: fallback };
}"""


BATCH_DETAIL_FETCH_JS = """async (jobIds) => {
  const extractFormattedText = (el) => {
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone.querySelectorAll("br").forEach((br) => br.replaceWith("\\n"));
    clone.querySelectorAll("li").forEach((li) => {
      li.insertAdjacentText("afterbegin", "• ");
      li.insertAdjacentText("beforeend", "\\n");
    });
    clone.querySelectorAll("p, div, h1, h2, h3, h4, ul, ol").forEach((blk) => {
      blk.insertAdjacentText("beforeend", "\\n");
    });
    return (clone.textContent || "")
      .replace(/[ \\t]+/g, " ")
      .replace(/\\n[ \\t]+/g, "\\n")
      .replace(/\\n{3,}/g, "\\n\\n")
      .trim();
  };

  const results = await Promise.all(
    jobIds.map(async (id) => {
      try {
        const res = await fetch("https://id.jobstreet.com/id/job/" + encodeURIComponent(id), {
          credentials: "same-origin",
        });
        if (!res.ok) {
          return { id, status: res.status, challenge: res.status === 403 || res.status === 429 || res.status === 503 };
        }
        const html = await res.text();
        const lowerTitleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
        const pageTitle = lowerTitleMatch ? lowerTitleMatch[1].toLowerCase() : "";
        if (
          pageTitle.includes("just a moment") ||
          pageTitle.includes("tunggu sebentar") ||
          pageTitle.includes("checking your browser") ||
          pageTitle.includes("attention required") ||
          pageTitle.includes("access denied") ||
          pageTitle.includes("verify you are human")
        ) {
          return { id, status: res.status, challenge: true };
        }

        const doc = new DOMParser().parseFromString(html, "text/html");
        const descEl = doc.querySelector('[data-automation="jobAdDetails"]');
        const logoEl = doc.querySelector('[data-automation="company logo"] img, img[data-automation="company-logo"]');
        const workTypeEl = doc.querySelector('[data-automation="job-detail-work-type"]');
        const salaryEl = doc.querySelector('[data-automation="job-detail-salary"]');

        return {
          id,
          status: res.status,
          challenge: false,
          descriptionRaw: extractFormattedText(descEl),
          companyLogoUrl: logoEl ? logoEl.getAttribute("src") : null,
          workTypeText: workTypeEl ? workTypeEl.textContent?.trim() : null,
          salaryText: salaryEl ? salaryEl.textContent?.trim() : null,
        };
      } catch (err) {
        return { id, status: 0, challenge: false, error: String(err).slice(0, 120) };
      }
    })
  );
  return results;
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


def build_search_plan(limit: int) -> list[tuple[str, int]]:
    """Order search URLs like Kalibrr/Glints/Dealls: intern -> entry-level -> roles -> cities -> general."""
    if limit <= 20:
        return [
            ("https://id.jobstreet.com/id/jobs?sortmode=ListedDate&page=1", limit),
        ]

    intern_cap = min(limit, max(15, int(limit * 0.45)))
    entry_cap = min(limit, max(intern_cap, int(limit * 0.78)))
    plan: list[tuple[str, int]] = []

    intern_pages = 3 if limit >= 500 else 1
    for kw in INTERN_QUERIES:
        for p in range(1, intern_pages + 1):
            plan.append(
                (
                    f"https://id.jobstreet.com/id/jobs?keywords={quote_plus(kw)}&sortmode=ListedDate&page={p}",
                    intern_cap,
                )
            )

    entry_pages = 3 if limit >= 600 else 1
    for kw in ENTRY_QUERIES:
        for p in range(1, entry_pages + 1):
            plan.append(
                (
                    f"https://id.jobstreet.com/id/jobs?keywords={quote_plus(kw)}&sortmode=ListedDate&page={p}",
                    entry_cap,
                )
            )

    role_pages = 3 if limit >= 1200 else (2 if limit >= 300 else 1)
    for kw in WHITE_COLLAR_ROLE_QUERIES:
        for p in range(1, role_pages + 1):
            plan.append(
                (
                    f"https://id.jobstreet.com/id/jobs?keywords={quote_plus(kw)}&sortmode=ListedDate&page={p}",
                    limit,
                )
            )

    city_pages = 2 if limit >= 800 else 1
    for kw in CITY_AND_MODE_QUERIES:
        for p in range(1, city_pages + 1):
            plan.append(
                (
                    f"https://id.jobstreet.com/id/jobs?keywords={quote_plus(kw)}&sortmode=ListedDate&page={p}",
                    limit,
                )
            )

    general_pages = min(35, max(4, (limit // 25) + 2))
    for p in range(1, general_pages + 1):
        plan.append(
            (
                f"https://id.jobstreet.com/id/jobs?sortmode=ListedDate&page={p}",
                limit,
            )
        )

    return plan


def build_fallback_description(item: dict[str, Any], allow_summary_fallback: bool) -> str:
    fallback_parts = [
        *(item.get("bulletPoints") or []),
        str(item.get("teaser") or "").strip(),
    ]
    desc = "\n".join([p for p in fallback_parts if p]).strip()
    if len(desc) >= 20 or not allow_summary_fallback:
        return desc

    meta_parts = [
        f"{item['title']} at {item['companyName']} ({item['locationRaw']})",
        item.get("workTypeText"),
        item.get("categoryHint"),
        item.get("salaryText"),
    ]
    combined = " — ".join([str(p).strip() for p in meta_parts if p and str(p).strip()])
    return f"{combined}\n{desc}".strip() if desc else combined


def build_enriched_job(
    item: dict[str, Any],
    desc: str,
    res: dict[str, Any] | None = None,
) -> dict[str, Any]:
    raw_logo = res.get("companyLogoUrl") if res else None
    logo_url = (
        raw_logo.strip()
        if isinstance(raw_logo, str) and raw_logo.startswith(("http://", "https://"))
        else None
    )
    return {
        "externalId": item["externalId"],
        "sourceUrl": item["sourceUrl"],
        "title": item["title"],
        "companyName": item["companyName"],
        "companyLogoUrl": logo_url,
        "locationRaw": item["locationRaw"],
        "salaryText": (res.get("salaryText") if res else None) or item.get("salaryText"),
        "workTypeText": (res.get("workTypeText") if res else None) or item.get("workTypeText"),
        "workModeHint": item.get("workModeHint"),
        "categoryHint": item.get("categoryHint"),
        "descriptionRaw": desc,
        "postedAt": item.get("postedAt"),
        "isFeatured": bool(item.get("isFeatured", False)),
    }


async def fetch_details_via_browser_fetch(
    page: Any,
    candidates: list[dict[str, Any]],
    warnings: list[str],
) -> tuple[list[dict[str, Any]], str | None]:
    enriched: list[dict[str, Any]] = []
    challenge_hits = 0
    detail_challenge_error: str | None = None

    for idx in range(0, len(candidates), DETAIL_BATCH_SIZE):
        chunk = candidates[idx : idx + DETAIL_BATCH_SIZE]
        if challenge_hits >= 3:
            # Keep remaining usable items with fallback teaser/metadata if details hit rate limits
            for item in chunk:
                desc = build_fallback_description(item, allow_summary_fallback=True)
                if len(desc) >= 20:
                    enriched.append(build_enriched_job(item, desc))
            continue

        ids = [item["externalId"] for item in chunk]
        try:
            batch_res = await page.evaluate(BATCH_DETAIL_FETCH_JS, ids)
        except Exception as exc:
            warnings.append(f"JobStreet detail batch error: {str(exc)[:120]}")
            batch_res = []

        by_id = {
            str(entry.get("id")): entry
            for entry in (batch_res if isinstance(batch_res, list) else [])
            if isinstance(entry, dict) and entry.get("id")
        }

        for item in chunk:
            res = by_id.get(item["externalId"], {})
            is_item_challenge = bool(res.get("challenge"))
            if is_item_challenge:
                challenge_hits += 1
                detail_challenge_error = (
                    f"JobStreet detail fetch blocked by challenge/rate-limit (status={res.get('status')})"
                )
                warnings.append(
                    f"JobStreet detail challenge/rate-limit on {item['externalId']} (status={res.get('status')})"
                )

            desc = str(res.get("descriptionRaw") or "").strip()
            if len(desc) < 20:
                desc = build_fallback_description(
                    item, allow_summary_fallback=is_item_challenge or challenge_hits >= 3
                )

            if len(desc) < 20:
                continue

            enriched.append(build_enriched_job(item, desc, res))

        await asyncio.sleep(random.uniform(0.8, 1.5))

    return enriched, detail_challenge_error


async def run_harvest(limit: int, headless: bool) -> dict[str, Any]:
    from playwright.async_api import async_playwright

    warnings: list[str] = []
    seen_ids: set[str] = set()
    company_counts: dict[str, int] = {}
    candidates: list[dict[str, Any]] = []
    saw_search_ok = False
    challenge_error: str | None = None
    consecutive_challenges = 0

    search_plan = build_search_plan(limit)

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
        await page.route(
            "**/*",
            lambda route: route.abort()
            if route.request.resource_type in ("image", "media", "font", "stylesheet")
            else route.continue_(),
        )

        try:
            for search_url, step_cap in search_plan:
                if (
                    len(candidates) >= limit
                    or consecutive_challenges >= MAX_SEARCH_CONSECUTIVE_CHALLENGES
                ):
                    break
                if len(candidates) >= step_cap:
                    continue

                try:
                    resp = await page.goto(search_url, wait_until="domcontentloaded", timeout=25000)
                    await asyncio.sleep(random.uniform(0.65, 1.35))
                    challenge = await is_challenge_page(page, resp.status if resp else None)
                    if challenge:
                        consecutive_challenges += 1
                        challenge_error = challenge
                        warnings.append(f"JobStreet search blocked ({search_url}): {challenge}")
                        continue

                    try:
                        await page.wait_for_selector(
                            'article[data-card-type="JobCard"]', timeout=10000
                        )
                    except Exception:
                        continue

                    consecutive_challenges = 0
                    saw_search_ok = True
                    payload = await page.evaluate(SEARCH_EXTRACT_JS)
                    raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []

                    if not raw_jobs:
                        continue

                    for raw in raw_jobs:
                        if len(candidates) >= limit or len(candidates) >= step_cap:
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
                    warnings.append(f"JobStreet search error ({search_url}): {str(exc)[:120]}")

            jobs: list[dict[str, Any]] = []
            if candidates:
                jobs, detail_challenge_error = await fetch_details_via_browser_fetch(
                    page, candidates, warnings
                )
                if detail_challenge_error and not challenge_error:
                    challenge_error = detail_challenge_error
        finally:
            await page.close()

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
    parser.add_argument("--limit", type=int, default=2000)
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()

    limit = max(1, min(args.limit, 6500))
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
