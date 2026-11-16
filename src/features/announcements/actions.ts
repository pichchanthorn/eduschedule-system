"use server";

import { entityId, runAsAdmin, type ActionResult } from "@/features/students/run";
import {
  archiveAnnouncement,
  createAnnouncement,
  publishAnnouncement,
  scheduleAnnouncement,
  unscheduleAnnouncement,
  updateAnnouncement,
} from "./announcements";

// The server actions of announcement management: thin shells over the data functions, which re-check the administrator in
// the database. The reply carries only what the screen needs.

export async function createAnnouncementAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("createAnnouncementAction", async (actorId) => ({ id: (await createAnnouncement(actorId, input)).id }));
}

export async function updateAnnouncementAction(id: unknown, input: unknown): Promise<ActionResult<{ id: string; revisionCount: number }>> {
  return runAsAdmin("updateAnnouncementAction", async (actorId) => {
    const updated = await updateAnnouncement(actorId, entityId(id), input);
    return { id: updated.id, revisionCount: updated.revisionCount };
  });
}

export async function publishAnnouncementAction(id: unknown): Promise<ActionResult<{ recipients: number }>> {
  return runAsAdmin("publishAnnouncementAction", (actorId) => publishAnnouncement(actorId, entityId(id)));
}

export async function scheduleAnnouncementAction(id: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("scheduleAnnouncementAction", async (actorId) => ({ id: (await scheduleAnnouncement(actorId, entityId(id), input)).id }));
}

export async function unscheduleAnnouncementAction(id: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("unscheduleAnnouncementAction", async (actorId) => {
    await unscheduleAnnouncement(actorId, entityId(id));
    return { id: entityId(id) };
  });
}

export async function archiveAnnouncementAction(id: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("archiveAnnouncementAction", async (actorId) => {
    await archiveAnnouncement(actorId, entityId(id));
    return { id: entityId(id) };
  });
}
