import {
  DEFAULT_ADMIN_FEEDBACK_LIMIT,
  getAdminFeedbackSummary,
  listAdminFeedback,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminFeedbackWorkspace } from "@/components/admin/AdminFeedbackWorkspace";
import { type AdminPaginatedFeedbackData, serializeAdminFeedbackItem } from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masukan Pameran Admin — LamarIn",
  description:
    "Panel administrasi LamarIn untuk meninjau penilaian usability, UI/UX, nilai bisnis, moderasi komentar, dan ekspor CSV.",
  robots: {
    index: false,
    follow: false,
  },
};

const EMPTY_FEEDBACK_DATA: AdminPaginatedFeedbackData = {
  summary: {
    totalCount: 0,
    avgUsability: 0,
    avgUi: 0,
    avgBusinessValue: 0,
    roleBreakdown: [],
  },
  items: [],
  nextCursor: null,
  hasNextPage: false,
};

export default async function AdminFeedbackPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/feedback");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  let initialData: AdminPaginatedFeedbackData = EMPTY_FEEDBACK_DATA;
  let initialLoadError = false;

  try {
    const [summary, page] = await Promise.all([
      getAdminFeedbackSummary(),
      listAdminFeedback({ limit: DEFAULT_ADMIN_FEEDBACK_LIMIT }),
    ]);
    initialData = {
      summary,
      items: page.items.map(serializeAdminFeedbackItem),
      nextCursor: page.nextCursor,
      hasNextPage: page.hasNextPage,
    };
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminFeedbackWorkspace
      initialData={initialData}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
    />
  );
}
