import { DEFAULT_TRACKER_PAGE_SIZE, listSavedApplicationsForUser } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TrackerWorkspace } from "@/components/tracker/TrackerWorkspace";
import type { TrackerApplicationItem } from "@/components/tracker/tracker-constants";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pelacak Lamaran Kerja | LamarIn",
  description:
    "Pantau progres setiap lamaran kerjamu dari tersimpan, dilamar, wawancara, hingga penawaran masuk di satu papan terpadu.",
  robots: { index: false, follow: false },
};

export default async function VerifiedTrackerPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=%2Ftracker");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const pageData = await listSavedApplicationsForUser({
    userId: session.userId,
    limit: DEFAULT_TRACKER_PAGE_SIZE,
  });

  const initialItems: TrackerApplicationItem[] = pageData.items.map((item) => ({
    ...item,
    appliedAt: item.appliedAt ? item.appliedAt.toISOString() : null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  }));

  return (
    <TrackerWorkspace
      initialItems={initialItems}
      initialNextCursor={pageData.nextCursor}
      initialStatusCounts={pageData.statusCounts}
    />
  );
}
