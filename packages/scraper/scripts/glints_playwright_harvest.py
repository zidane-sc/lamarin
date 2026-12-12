#!/usr/bin/env python3
"""Playwright-stealth Glints Indonesia harvester for @lamarin/scraper.

Uses headless Chromium with playwright-stealth to bypass Cloudflare/bot
challenges on glints.com/id, then harvests explore pages via in-browser
fetch + __NEXT_DATA__ / DOM parsing.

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
MAX_CONSECUTIVE_CHALLENGES = 3

KEYWORDS = [
    "Magang",
    "Intern",
    "PKL",
    "Fresh Graduate",
    "Junior",
    "Management Trainee",
    "Entry Level",
    "Software Engineer",
    "Frontend",
    "Backend",
    "Fullstack",
    "Mobile Developer",
    "QA Engineer",
    "DevOps",
    "Data Analyst",
    "Data Science",
    "UI UX Designer",
    "Graphic Design",
    "Digital Marketing",
    "Social Media",
    "Content Writer",
    "Product Manager",
    "Project Manager",
    "Accounting",
    "Finance",
    "Tax",
    "Audit",
    "Human Resources",
    "Recruitment",
    "Operations",
    "Business Development",
    "Sales",
    "Admin",
    "Customer Service",
]

CITIES_AND_MODES = [
    "Jakarta",
    "Bandung",
    "Surabaya",
    "Tangerang",
    "Bekasi",
    "Yogyakarta",
    "Bali",
    "Medan",
    "Remote",
]

EXPLORE_URLS = [
    *[
        f"https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&page={page}"
        for page in range(1, 11)
    ],
    *[
        f"https://glints.com/id/opportunities/jobs/explore?country=ID&page={page}"
        for page in range(1, 26)
    ],
    *[
        f"https://glints.com/id/opportunities/jobs/explore?country=ID&keyword={quote_plus(kw)}&page={page}"
        for kw in KEYWORDS
        for page in range(1, 4)
    ],
    *[
        f"https://glints.com/id/opportunities/jobs/explore?country=ID&keyword={quote_plus(city)}&page={page}"
        for city in CITIES_AND_MODES
        for page in range(1, 4)
    ],
]

CHALLENGE_MARKERS = (
    "just a moment",
    "tunggu sebentar",
    "checking your browser",
    "attention required",
    "verify you are human",
    "cf-browser-verification",
    "__cf_chl_",
    "enable javascript and cookies",
    "access denied",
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


def is_challenge_html(html: str) -> bool:
    sample = html[:8000].lower()
    return any(marker in sample for marker in CHALLENGE_MARKERS)


EXTRACT_GLINTS_JS = """
(html) => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const jobs = [];
  const seen = new Set();

  // 1. Try __NEXT_DATA__
  const nextDataEl = doc.querySelector("script#__NEXT_DATA__");
  if (nextDataEl && nextDataEl.textContent) {
    try {
      const data = JSON.parse(nextDataEl.textContent);
      const stack = [data];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node)) {
          for (const item of node) stack.push(item);
          continue;
        }
        if (
          typeof node.id === "string" &&
          typeof node.title === "string" &&
          node.company &&
          typeof node.company.name === "string"
        ) {
          const id = node.id.trim();
          if (id && !seen.has(id)) {
            seen.add(id);
            const locParts = [];
            if (node.city && node.city.name) locParts.push(node.city.name);
            if (node.country && node.country.name) locParts.push(node.country.name);
            const locationRaw = locParts.join(", ") || "Indonesia";
            let salaryText = null;
            if (node.salaries && Array.isArray(node.salaries) && node.salaries.length > 0) {
              const s = node.salaries[0];
              if (s && s.minAmount && s.maxAmount) {
                salaryText = `${s.currencyCode || "IDR"} ${s.minAmount} - ${s.maxAmount}`;
              }
            }
            const slug = (node.title || "job")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") || "job";
            jobs.push({
              externalId: id,
              sourceUrl: `https://glints.com/id/opportunities/jobs/${encodeURIComponent(slug)}/${encodeURIComponent(id)}`,
              title: node.title.trim(),
              companyName: node.company.name.trim(),
              companyLogoUrl: node.company.logo || null,
              locationRaw,
              salaryText,
              workTypeText: node.type || null,
              workModeHint: node.workArrangement || null,
              categoryHint: node.category && node.category.name ? node.category.name : null,
              descriptionRaw: `${node.title.trim()} at ${node.company.name.trim()} (${locationRaw})`,
              postedAt: node.updatedAt || node.createdAt || null,
              isFeatured: Boolean(node.isHot),
            });
          }
        }
        for (const val of Object.values(node)) {
          if (val && typeof val === "object") stack.push(val);
        }
      }
    } catch {}
  }

  // 2. Fallback: DOM job cards
  if (jobs.length === 0) {
    const links = doc.querySelectorAll('a[href*="/opportunities/jobs/"]');
    for (const link of links) {
      const href = link.getAttribute("href") || "";
      if (!href || href.includes("/explore")) continue;
      const parts = href.split("?")[0].split("/").filter(Boolean);
      const idx = parts.indexOf("jobs");
      if (idx === -1 || idx + 1 >= parts.length) continue;
      const externalId = parts[parts.length - 1];
      if (!externalId || seen.has(externalId)) continue;
      const card = link.closest("div[class*='JobCard'], article, li") || link.parentElement;
      const title = (link.textContent || "").trim();
      if (!title || title.length < 3) continue;
      const companyEl = card ? card.querySelector("a[href*='/companies/'], [class*='CompanyName']") : null;
      const companyName = companyEl ? (companyEl.textContent || "").trim() : "Perusahaan di Glints";
      seen.add(externalId);
      jobs.push({
        externalId,
        sourceUrl: href.startsWith("http") ? href : `https://glints.com${href.startsWith("/") ? "" : "/"}${href}`,
        title,
        companyName,
        companyLogoUrl: null,
        locationRaw: "Indonesia",
        salaryText: null,
        workTypeText: null,
        workModeHint: null,
        categoryHint: null,
        descriptionRaw: `${title} at ${companyName} (Indonesia)`,
        postedAt: null,
        isFeatured: false,
      });
    }
  }

  return jobs;
}
"""


async def apply_stealth(page: Any) -> None:
    try:
        from playwright_stealth import Stealth

        await Stealth().apply_stealth_async(page)
        return
    except ImportError:
        pass
    try:
        from playwright_stealth import stealth_async

        await stealth_async(page)
    except ImportError:
        pass


async def harvest_glints(limit: int) -> dict[str, Any]:
    from playwright.async_api import async_playwright

    warnings: list[str] = []
    collected: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    company_counts: dict[str, int] = {}
    consecutive_challenges = 0

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
            ],
        )
        context = await browser.new_context(
            user_agent=DEFAULT_USER_AGENT,
            locale="id-ID",
            timezone_id="Asia/Jakarta",
            viewport={"width": 1366, "height": 768},
        )
        page = await context.new_page()
        await apply_stealth(page)

        try:
            await page.goto(EXPLORE_URLS[0], wait_until="domcontentloaded", timeout=45000)
            await page.wait_for_timeout(random.randint(2500, 4500))
        except Exception as exc:
            warnings.append(f"Initial Glints navigation warning: {exc}")

        for url in EXPLORE_URLS:
            if len(collected) >= limit:
                break
            if consecutive_challenges >= MAX_CONSECUTIVE_CHALLENGES:
                warnings.append("Stopped early after consecutive Cloudflare/bot challenges")
                break

            try:
                html = await page.evaluate(
                    """async (targetUrl) => {
                      const res = await fetch(targetUrl, { credentials: "include" });
                      return { status: res.status, text: await res.text() };
                    }""",
                    url,
                )
                status_code = html.get("status", 0)
                body = html.get("text", "")
                if status_code in (403, 429, 503) or is_challenge_html(body):
                    consecutive_challenges += 1
                    warnings.append(f"Challenge/blocked ({status_code}) on {url}")
                    await page.wait_for_timeout(random.randint(2000, 4000))
                    continue

                consecutive_challenges = 0
                extracted = await page.evaluate(EXTRACT_GLINTS_JS, body)
                for item in extracted:
                    if len(collected) >= limit:
                        break
                    ext_id = str(item.get("externalId", "")).strip()
                    title = str(item.get("title", "")).strip()
                    company = str(item.get("companyName", "")).strip()
                    location = str(item.get("locationRaw", "") or "Indonesia").strip()
                    if not ext_id or not title or not company or ext_id in seen_ids:
                        continue
                    if OUT_OF_SCOPE_TITLE_REGEX.search(title) or FOREIGN_LOCATION_REGEX.search(location):
                        continue
                    c_key = company.lower()
                    if company_counts.get(c_key, 0) >= MAX_PER_COMPANY:
                        continue
                    seen_ids.add(ext_id)
                    company_counts[c_key] = company_counts.get(c_key, 0) + 1
                    collected.append(item)

                await page.wait_for_timeout(random.randint(700, 1500))
            except Exception as exc:
                warnings.append(f"Fetch error on {url}: {exc}")

        await browser.close()

    if not collected:
        return {
            "status": "failed",
            "warnings": warnings,
            "errorSummary": "Glints Playwright harvester collected 0 eligible jobs",
            "jobs": [],
        }

    return {
        "status": "partial" if warnings else "success",
        "warnings": warnings,
        "errorSummary": None,
        "jobs": collected,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Glints Playwright stealth harvester")
    parser.add_argument("--limit", type=int, default=2500)
    args = parser.parse_args()

    result = asyncio.run(harvest_glints(max(1, args.limit)))
    sys.stdout.write(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
