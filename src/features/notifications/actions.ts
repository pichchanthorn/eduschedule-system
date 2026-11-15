"use server";

import { entityId, runAsStudent, type ActionResult } from "@/features/students/run";
import { markAllMyNotificationsRead, markMyNotificationRead } from "./center";

// What a student can do to their notifications: mark one as read, or mark all as read. There is nothing else: a student
// cannot delete a notification. Who the student is comes from the session, never from the request.

export async function markNotificationReadAction(id: unknown): Promise<ActionResult<{ marked: boolean }>> {
  return runAsStudent("markNotificationReadAction", async (studentId) => ({ marked: await markMyNotificationRead(studentId, entityId(id)) }));
}

export async function markAllNotificationsReadAction(): Promise<ActionResult<{ count: number }>> {
  return runAsStudent("markAllNotificationsReadAction", async (studentId) => ({ count: await markAllMyNotificationsRead(studentId) }));
}
