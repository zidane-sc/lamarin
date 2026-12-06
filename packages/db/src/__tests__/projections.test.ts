import { describe, expect, it } from "vitest";
import {
  CV_LOCKED_PREVIEW_COLUMNS,
  CV_SUMMARY_COLUMNS,
  JOB_CARD_COLUMNS,
  JOB_DETAIL_COLUMNS,
  PROFILE_AUTH_COLUMNS,
  PROFILE_SETTINGS_COLUMNS,
  PUBLIC_SCRAPE_RUN_COLUMNS,
  SCRAPE_RUN_SUMMARY_COLUMNS,
  TRACKER_BOARD_COLUMNS,
  USER_JOB_PREFERENCES_COLUMNS,
} from "../projections/index";

function getColumnNames(projection: Record<string, { name: string }>): string[] {
  return Object.values(projection).map((column) => column.name);
}

describe("explicit database projections", () => {
  it("never exposes vector embeddings in any projection", () => {
    const allProjections = [
      JOB_CARD_COLUMNS,
      JOB_DETAIL_COLUMNS,
      CV_SUMMARY_COLUMNS,
      CV_LOCKED_PREVIEW_COLUMNS,
      TRACKER_BOARD_COLUMNS,
      SCRAPE_RUN_SUMMARY_COLUMNS,
      PUBLIC_SCRAPE_RUN_COLUMNS,
      PROFILE_AUTH_COLUMNS,
      PROFILE_SETTINGS_COLUMNS,
      USER_JOB_PREFERENCES_COLUMNS,
    ];

    for (const projection of allProjections) {
      const sqlColumns = getColumnNames(projection);
      expect(sqlColumns).not.toContain("embedding");
      expect(Object.keys(projection)).not.toContain("embedding");
    }
  });

  it("excludes heavy job columns from list and tracker projections", () => {
    const jobCardSqlColumns = getColumnNames(JOB_CARD_COLUMNS);
    expect(jobCardSqlColumns).not.toContain("description_raw");
    expect(jobCardSqlColumns).not.toContain("requirements_json");
    expect(jobCardSqlColumns).not.toContain("embedding");
    expect(jobCardSqlColumns).toContain("summary_short");
    expect(jobCardSqlColumns).toContain("required_skills");

    const trackerSqlColumns = getColumnNames(TRACKER_BOARD_COLUMNS);
    expect(trackerSqlColumns).not.toContain("description_raw");
    expect(trackerSqlColumns).not.toContain("requirements_json");
    expect(trackerSqlColumns).not.toContain("embedding");
  });

  it("includes full description in job detail projection while still excluding embedding", () => {
    const jobDetailSqlColumns = getColumnNames(JOB_DETAIL_COLUMNS);
    expect(jobDetailSqlColumns).toContain("description_raw");
    expect(jobDetailSqlColumns).toContain("requirements_json");
    expect(jobDetailSqlColumns).not.toContain("embedding");
  });

  it("excludes raw_text and embedding from CV summary and enforces lock gate on preview projection", () => {
    const cvSummarySqlColumns = getColumnNames(CV_SUMMARY_COLUMNS);
    expect(cvSummarySqlColumns).not.toContain("raw_text");
    expect(cvSummarySqlColumns).not.toContain("embedding");

    const cvLockedSqlColumns = getColumnNames(CV_LOCKED_PREVIEW_COLUMNS);
    expect(cvLockedSqlColumns).not.toContain("raw_text");
    expect(cvLockedSqlColumns).not.toContain("embedding");
    expect(cvLockedSqlColumns).not.toContain("review_json");
    expect(cvLockedSqlColumns).not.toContain("parsed_json");
    expect(cvLockedSqlColumns).not.toContain("storage_path");
    expect(cvLockedSqlColumns).not.toContain("file_sha256");
  });

  it("excludes heavy logs_json from scrape_runs summary projection", () => {
    const scrapeSummarySqlColumns = getColumnNames(SCRAPE_RUN_SUMMARY_COLUMNS);
    expect(scrapeSummarySqlColumns).not.toContain("logs_json");
    expect(scrapeSummarySqlColumns).toContain("source_portal");
    expect(scrapeSummarySqlColumns).toContain("status");

    const publicScrapeSqlColumns = getColumnNames(PUBLIC_SCRAPE_RUN_COLUMNS);
    expect(publicScrapeSqlColumns).not.toContain("logs_json");
    expect(publicScrapeSqlColumns).not.toContain("triggered_by_user_id");
    expect(publicScrapeSqlColumns).not.toContain("github_run_id");
    expect(publicScrapeSqlColumns).not.toContain("error_summary");
    expect(publicScrapeSqlColumns).toContain("source_portal");
    expect(publicScrapeSqlColumns).toContain("status");
  });

  it("includes expected auth columns in PROFILE_AUTH_COLUMNS", () => {
    expect(Object.keys(PROFILE_AUTH_COLUMNS)).toEqual([
      "id",
      "email",
      "fullName",
      "avatarUrl",
      "emailVerifiedAt",
      "role",
    ]);
  });

  it("includes safe account and job preference columns in PROFILE_SETTINGS_COLUMNS and USER_JOB_PREFERENCES_COLUMNS", () => {
    expect(Object.keys(PROFILE_SETTINGS_COLUMNS)).toEqual([
      "id",
      "email",
      "fullName",
      "avatarUrl",
      "emailVerifiedAt",
      "role",
      "preferredCity",
      "preferredWorkMode",
      "preferredClusters",
      "preferredRoles",
      "preferredEmploymentTypes",
      "preferredExperienceLevels",
      "preferredSalaryMin",
      "preferSalaryDisclosed",
      "createdAt",
      "updatedAt",
    ]);
    expect(Object.keys(USER_JOB_PREFERENCES_COLUMNS)).toEqual([
      "preferredCity",
      "preferredWorkMode",
      "preferredClusters",
      "preferredRoles",
      "preferredEmploymentTypes",
      "preferredExperienceLevels",
      "preferredSalaryMin",
      "preferSalaryDisclosed",
    ]);
  });
});
