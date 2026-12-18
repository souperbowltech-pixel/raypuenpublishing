import type { NextRequest } from "next/server";
import { adminJson, readAdminJson } from "@/lib/admin-request";
import {
  checkParentPresence, isPartnerLevel, isUuid, LEVEL_LABEL, PARENT_LEVEL, readParentId, validatePartnerFields,
  type PartnerLevel,
} from "@/lib/partners";
import {
  confirmPartner, createPartner, deletePartner, partnerLevel, searchPartners, updatePartner, type WriteFailure,
} from "@/lib/partner-store";

export const dynamic = "force-dynamic";

/**
 * Ray's church network records, from /admin/partners: add, edit (including
 * moving a body under another), confirm a pending sign up, remove, and search
 * for a body to move under.
 * Every action goes through the admin checks in readAdminJson first.
 */

const UNAVAILABLE = "The church network list cannot be reached right now. Please try again in a few minutes.";

function refused(reason: WriteFailure, level?: PartnerLevel) {
  switch (reason) {
    case "duplicate":
      return adminJson({ error: "There is already one with this name in the same place.", field: "name" }, 409);
    case "parent-level": {
      const above = level ? PARENT_LEVEL[level] : null;
      return adminJson({ error: above ? `A ${LEVEL_LABEL[level!]} must sit under a ${LEVEL_LABEL[above]}.` : "That cannot sit there.", field: "parentId" }, 409);
    }
    case "parent-missing":
      return adminJson({ error: "The body to place it under no longer exists. Please reload the page.", field: "parentId" }, 409);
    case "has-children":
      return adminJson({ error: "This still has bodies under it. Move or remove those first." }, 409);
    case "not-found":
      return adminJson({ error: "This record no longer exists. Please reload the page." }, 404);
    case "unavailable":
      return adminJson({ error: UNAVAILABLE }, 503);
    default:
      return adminJson({ error: "That could not be saved. Please try again." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const read = await readAdminJson(req, "admin-partners");
  if (!read.ok) return read.response;
  const { body } = read;

  switch (body.action) {
    case "create": {
      if (!isPartnerLevel(body.level)) return adminJson({ error: "Please choose a level.", field: "level" }, 400);
      const level = body.level;
      const parentId = readParentId(body.parentId);
      if (parentId === undefined) return adminJson({ error: "Please choose where it sits.", field: "parentId" }, 400);
      const placed = checkParentPresence(level, parentId);
      if (placed) return adminJson({ error: placed.error, field: placed.field }, 400);
      const fields = validatePartnerFields(body, level);
      if (!fields.ok) return adminJson({ error: fields.error, field: fields.field }, 400);

      const created = await createPartner({ ...fields.value, level, parentId });
      return created.ok ? adminJson({ id: created.id }, 201) : refused(created.reason, level);
    }

    case "update": {
      if (!isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);
      // An edit always says where the body sits. Left out, it would read as
      // "nothing above it" and quietly take a church out of its Conference.
      if (!("parentId" in body)) return adminJson({ error: "Please choose where it sits.", field: "parentId" }, 400);
      const parentId = readParentId(body.parentId);
      if (parentId === undefined) return adminJson({ error: "Please choose where it sits.", field: "parentId" }, 400);
      if (parentId === body.id.toLowerCase()) return adminJson({ error: "A body cannot sit under itself.", field: "parentId" }, 400);

      // The level decides which fields and which parent are allowed, so it is read first.
      const level = await partnerLevel(body.id);
      if (level === null) return adminJson({ error: UNAVAILABLE }, 503);
      if (level === "missing") return refused("not-found");
      const placed = checkParentPresence(level, parentId);
      if (placed) return adminJson({ error: placed.error, field: placed.field }, 400);
      const fields = validatePartnerFields(body, level);
      if (!fields.ok) return adminJson({ error: fields.error, field: fields.field }, 400);

      const updated = await updatePartner(body.id, fields.value, parentId);
      return updated.ok ? adminJson({ ok: true }) : refused(updated.reason, level);
    }

    case "delete": {
      if (!isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);
      const removed = await deletePartner(body.id);
      return removed.ok ? adminJson({ ok: true }) : refused(removed.reason);
    }

    case "confirm": {
      if (!isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);
      const confirmed = await confirmPartner({ id: body.id });
      if (confirmed === "missing") return refused("not-found");
      if (confirmed === "unavailable") return refused("unavailable");
      // Confirming twice (two tabs, or the body above clicked first) is not a problem to report.
      return adminJson({ ok: true, already: confirmed === "already" });
    }

    case "search": {
      const { query, level } = body;
      if (typeof query !== "string") return adminJson({ error: "Invalid request." }, 400);
      if (level !== undefined && !isPartnerLevel(level)) return adminJson({ error: "Invalid request." }, 400);
      const hits = await searchPartners(query, level);
      return hits === null ? adminJson({ error: UNAVAILABLE }, 503) : adminJson({ hits });
    }

    default:
      return adminJson({ error: "Invalid request." }, 400);
  }
}
