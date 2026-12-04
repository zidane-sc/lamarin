import { deleteAllUserCvData, listUserCvStoragePaths } from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const STORAGE_REMOVE_BATCH_SIZE = 100;

export async function DELETE(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  try {
    const storagePaths = await timing.measure("db.account.listCvPaths", () =>
      listUserCvStoragePaths(userId),
    );

    let deletedStorageFilesCount = 0;
    if (storagePaths.length > 0) {
      let removeStorageBatch:
        | ((paths: string[]) => Promise<{ data: unknown; error: unknown }>)
        | null = null;
      try {
        const admin = createAdminSupabaseClient();
        removeStorageBatch = (paths: string[]) => admin.storage.from("cv-files").remove(paths);
      } catch {
        removeStorageBatch = null;
      }

      if (removeStorageBatch) {
        try {
          for (let i = 0; i < storagePaths.length; i += STORAGE_REMOVE_BATCH_SIZE) {
            const batch = storagePaths.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
            const { data, error } = await removeStorageBatch(batch);
            if (error) {
              console.error("[account/cv-data] failed to remove storage objects", {
                requestId,
                userId,
              });
              return apiError({
                code: "INTERNAL_ERROR",
                status: 500,
                message: "Gagal menghapus file CV dari penyimpanan. Silakan coba lagi.",
                requestId,
                timing,
              });
            }
            deletedStorageFilesCount += Array.isArray(data) ? data.length : batch.length;
          }
        } catch {
          console.error("[account/cv-data] storage remove error", {
            requestId,
            userId,
          });
          return apiError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal menghapus file CV dari penyimpanan. Silakan coba lagi.",
            requestId,
            timing,
          });
        }
      }
    }

    const result = await timing.measure("db.account.deleteCvData", () =>
      deleteAllUserCvData(userId),
    );

    return apiSuccess(
      {
        deletedCvCount: result.deletedCvCount,
        deletedStorageFilesCount,
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menghapus data CV dari akun. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
