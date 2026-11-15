import { toPosterKey, type CoursePosterKey } from "./course-poster-keys";
import { isUuid } from "./poster-upload/http";

/**
 * What the course form has chosen for the poster. It is exactly one of two things, never both:
 *  - a built-in poster, or Automatic (`key: null`): the course's `imageKey`;
 *  - an uploaded picture: the course's `posterUploadId`.
 */
export type PosterChoice = { kind: "builtin"; key: CoursePosterKey | null } | { kind: "upload"; uploadId: string };

/** Automatic: no built-in key and no upload, so the neutral design picked from the course code is shown. */
export const AUTOMATIC: PosterChoice = { kind: "builtin", key: null };

/** The parts of the poster state that "Cancel new image" has to put back. */
export interface PosterSnapshot {
  /** The current choice. */
  choice: PosterChoice;
  /**
   * The uploaded picture offered as "Custom poster": the course's own saved one, or one uploaded in this form. It stays
   * when another poster is chosen (and can be chosen back), so nobody has to upload twice.
   */
  uploadId: string | null;
  /**
   * Has the admin used the picker? An edit that never touches it sends no poster at all, so the stored poster stays
   * exactly as it is (including an older key this version does not recognise, which the form can only show as
   * Automatic). Choosing anything, including Automatic after another poster, is an explicit change.
   */
  touched: boolean;
}

/**
 * Everything the form remembers about the poster. Plain data with small pure functions below, so the rules (what is
 * sent, what survives a failed save, what "Cancel new image" puts back) are the same on the screen and in the tests.
 */
export interface PosterState extends PosterSnapshot {
  /**
   * An upload made in this form and not saved yet (so no course uses it), with what the form showed just before it.
   * Null when there is none. A poster the course already has is never "unsaved": it is not in here, so it can never
   * be cancelled or deleted from the form.
   */
  unsaved: { uploadId: string; before: PosterSnapshot } | null;
}

/** The poster a course has now, as the form shows it. A stored key this version does not know reads as Automatic. */
function savedChoice(course?: { imageKey?: unknown; posterUploadId?: unknown } | null): PosterChoice {
  if (course && isUuid(course.posterUploadId)) return { kind: "upload", uploadId: course.posterUploadId };
  return { kind: "builtin", key: toPosterKey(course?.imageKey) };
}

/** The form's poster state when it opens: the course's own poster (or Automatic for a new course), untouched. */
export function initialPosterState(course?: { imageKey?: unknown; posterUploadId?: unknown } | null): PosterState {
  return {
    choice: savedChoice(course),
    uploadId: course && isUuid(course.posterUploadId) ? course.posterUploadId : null,
    touched: false,
    unsaved: null,
  };
}

/** The admin picked Automatic, a built-in poster, or the custom poster. An unsaved upload stays as it is. */
export function choosePoster(state: PosterState, choice: PosterChoice): PosterState {
  return { ...state, choice, touched: true };
}

/**
 * An upload finished: its id is kept, becomes the choice, and is remembered as unsaved together with what the form
 * showed before it. Nothing is saved to the course until Save.
 *
 * Uploading again while an earlier upload is still unsaved keeps the ORIGINAL "before" (the poster the course really
 * has), so cancelling later still goes back to that, not to the earlier unsaved picture. If the admin chose something
 * else after the earlier upload, that later choice is what the form showed "before" this one.
 */
export function posterUploaded(state: PosterState, uploadId: string): PosterState {
  const earlier = state.unsaved;
  const showedEarlierUpload = earlier !== null && state.choice.kind === "upload" && state.choice.uploadId === earlier.uploadId;
  const before: PosterSnapshot = earlier
    ? showedEarlierUpload
      ? earlier.before
      : { choice: state.choice, uploadId: earlier.before.uploadId, touched: state.touched }
    : { choice: state.choice, uploadId: state.uploadId, touched: state.touched };
  return { choice: { kind: "upload", uploadId }, uploadId, touched: true, unsaved: { uploadId, before } };
}

/**
 * "Cancel new image": drops the unsaved upload and goes back to what the form showed before it. If the admin has
 * chosen something else since the upload, that later choice stays. Only the poster state changes; with no unsaved
 * upload (including a poster the course already has) nothing changes at all.
 */
export function posterRemoved(state: PosterState): PosterState {
  const { unsaved } = state;
  if (!unsaved) return state;
  const showingIt = state.choice.kind === "upload" && state.choice.uploadId === unsaved.uploadId;
  return {
    choice: showingIt ? unsaved.before.choice : state.choice,
    uploadId: unsaved.before.uploadId,
    touched: showingIt ? unsaved.before.touched : state.touched,
    unsaved: null,
  };
}

/**
 * The state after a failed save. Nothing was saved, so the choice, the uploaded picture and the unsaved record stay
 * exactly as they were, ready for another try. The one exception is "the uploaded picture is gone" (expired, or used
 * already): its id is useless now, so the form goes back to the poster the course has (Automatic for a new course) and
 * asks for a new upload.
 */
export function posterAfterSaveError(
  state: PosterState,
  code: string,
  course?: { imageKey?: unknown; posterUploadId?: unknown } | null,
): PosterState {
  return code === "POSTER_UPLOAD_NOT_FOUND" ? initialPosterState(course) : state;
}

/** The poster part of a save request: exactly one field, or none (which means "leave the poster as it is"). */
export type PosterFields = { imageKey: CoursePosterKey | null } | { posterUploadId: string } | Record<string, never>;

/**
 * What to send for the poster:
 *  - an edit where the poster was never touched sends nothing, so the stored poster stays as it is;
 *  - a built-in poster sends only `imageKey`, and Automatic sends `imageKey: null` (which also lets go of an upload);
 *  - an uploaded picture sends only `posterUploadId` (the server claims it as part of the save).
 */
export function posterFields(state: PosterState, options: { editing: boolean }): PosterFields {
  if (options.editing && !state.touched) return {};
  return state.choice.kind === "upload" ? { posterUploadId: state.choice.uploadId } : { imageKey: state.choice.key };
}
