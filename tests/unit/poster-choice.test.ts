import { describe, expect, it } from "vitest";
import {
  AUTOMATIC,
  choosePoster,
  initialPosterState,
  posterAfterSaveError,
  posterFields,
  posterRemoved,
  posterUploaded,
  type PosterChoice,
  type PosterState,
} from "@/features/catalog/poster-choice";
import { courseInputSchema } from "@/features/catalog/schemas";

const A = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11"; // the course's saved upload
const B = "9c2d4e6f-1a3b-4c5d-8e7f-0a1b2c3d4e5f"; // a new upload

const NEW_COURSE = undefined;
const COURSE_AUTOMATIC = { imageKey: null, posterUploadId: null };
const COURSE_BUILTIN = { imageKey: "networking", posterUploadId: null };
const COURSE_UPLOADED = { imageKey: null, posterUploadId: A };

/** The rest of a valid course, so a request can be run through the real schema. */
const base = { code: "CS101", titleEn: "Intro", titleKm: "", description: "", credits: 3 };
/** What the server's schema makes of a request: it throws away nothing about the poster. */
const parse = (poster: object) => courseInputSchema.parse({ ...base, ...poster });
const fieldsOf = (state: PosterState, editing: boolean) => posterFields(state, { editing });

describe("the poster the form starts with", () => {
  it("a new course starts as Automatic, untouched", () => {
    expect(initialPosterState(NEW_COURSE)).toEqual({ choice: AUTOMATIC, uploadId: null, touched: false, unsaved: null });
  });

  it("an existing course starts with its own poster", () => {
    expect(initialPosterState(COURSE_BUILTIN).choice).toEqual({ kind: "builtin", key: "networking" });
    expect(initialPosterState(COURSE_AUTOMATIC).choice).toEqual(AUTOMATIC);
    expect(initialPosterState(COURSE_UPLOADED)).toEqual({ choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false, unsaved: null });
  });

  it("a stored key this version does not know is shown as Automatic", () => {
    expect(initialPosterState({ imageKey: "chemistry", posterUploadId: null }).choice).toEqual(AUTOMATIC);
  });
});

describe("what is sent", () => {
  it("an edit that never touched the poster sends no poster field at all (the stored poster is preserved)", () => {
    for (const course of [COURSE_AUTOMATIC, COURSE_BUILTIN, COURSE_UPLOADED, { imageKey: "chemistry", posterUploadId: null }]) {
      expect(fieldsOf(initialPosterState(course), true)).toEqual({});
    }
  });

  it("a new course sends its choice even when untouched: Automatic is imageKey null", () => {
    expect(fieldsOf(initialPosterState(NEW_COURSE), false)).toEqual({ imageKey: null });
  });

  it("choosing a built-in poster sends only imageKey", () => {
    const state = choosePoster(initialPosterState(COURSE_UPLOADED), { kind: "builtin", key: "accounting" });
    expect(fieldsOf(state, true)).toEqual({ imageKey: "accounting" });
  });

  it("choosing Automatic sends imageKey null, which clears a built-in or an uploaded poster", () => {
    expect(fieldsOf(choosePoster(initialPosterState(COURSE_BUILTIN), AUTOMATIC), true)).toEqual({ imageKey: null });
    expect(fieldsOf(choosePoster(initialPosterState(COURSE_UPLOADED), AUTOMATIC), true)).toEqual({ imageKey: null });
  });

  it("an uploaded picture sends only posterUploadId", () => {
    expect(fieldsOf(posterUploaded(initialPosterState(COURSE_BUILTIN), B), true)).toEqual({ posterUploadId: B });
    expect(fieldsOf(posterUploaded(initialPosterState(NEW_COURSE), B), false)).toEqual({ posterUploadId: B });
  });

  it("never sends both fields, for any choice", () => {
    const states = [
      initialPosterState(NEW_COURSE),
      choosePoster(initialPosterState(COURSE_UPLOADED), { kind: "builtin", key: "marketing" }),
      posterUploaded(initialPosterState(COURSE_BUILTIN), B),
      choosePoster(posterUploaded(initialPosterState(COURSE_BUILTIN), B), AUTOMATIC),
    ];
    for (const state of states) {
      for (const editing of [true, false]) {
        const keys = Object.keys(fieldsOf(state, editing));
        expect(keys.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("every request the form can make passes the server's own schema", () => {
    expect(parse(fieldsOf(initialPosterState(COURSE_BUILTIN), true))).not.toHaveProperty("imageKey");
    expect(parse(fieldsOf(choosePoster(initialPosterState(COURSE_UPLOADED), AUTOMATIC), true))).toMatchObject({ imageKey: null });
    expect(parse(fieldsOf(choosePoster(initialPosterState(COURSE_UPLOADED), { kind: "builtin", key: "networking" }), true))).toMatchObject({
      imageKey: "networking",
    });
    const uploaded = parse(fieldsOf(posterUploaded(initialPosterState(COURSE_BUILTIN), B), true));
    expect(uploaded.posterUploadId).toBe(B);
    expect(uploaded.imageKey).toBeUndefined();
  });
});

describe("uploading a picture", () => {
  it("keeps the returned id as the choice and as the custom option, and marks the poster as changed", () => {
    const state = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    expect(state).toEqual({
      choice: { kind: "upload", uploadId: B },
      uploadId: B,
      touched: true,
      unsaved: { uploadId: B, before: { choice: { kind: "builtin", key: "networking" }, uploadId: null, touched: false } },
    });
  });

  it("the custom option stays available after choosing a built-in poster, and can be chosen back", () => {
    let state = posterUploaded(initialPosterState(NEW_COURSE), B);
    state = choosePoster(state, { kind: "builtin", key: "mathematics" });
    expect(state.uploadId).toBe(B);
    state = choosePoster(state, { kind: "upload", uploadId: state.uploadId! });
    expect(fieldsOf(state, false)).toEqual({ posterUploadId: B });
  });

  it("a failed upload changes nothing: no function is called, so the previous poster stays", () => {
    // The picker calls onUploaded only on success. Here: the state before is exactly what a save would still send.
    const before = initialPosterState(COURSE_UPLOADED);
    expect(fieldsOf(before, true)).toEqual({});
    expect(before.choice).toEqual({ kind: "upload", uploadId: A });
  });

  it("a second upload replaces the first as the custom option", () => {
    const state = posterUploaded(posterUploaded(initialPosterState(NEW_COURSE), A), B);
    expect(state).toEqual({
      choice: { kind: "upload", uploadId: B },
      uploadId: B,
      touched: true,
      unsaved: { uploadId: B, before: { choice: AUTOMATIC, uploadId: null, touched: false } },
    });
  });
});

describe("after a failed save", () => {
  it("any ordinary failure keeps the choice and the uploaded picture exactly as they were, ready for a retry", () => {
    const uploaded = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    for (const code of ["COURSE_CODE_TAKEN", "VALIDATION", "BUSY", "UNKNOWN", "FORBIDDEN", "NOT_FOUND"]) {
      const next = posterAfterSaveError(uploaded, code, COURSE_BUILTIN);
      expect(next).toBe(uploaded);
      expect(fieldsOf(next, true)).toEqual({ posterUploadId: B });
    }
  });

  it("the upload is not treated as saved: the course's own poster is still the one on record", () => {
    // The state holds the new id only as a choice. The saved course (what the server has) is untouched by the form.
    const uploaded = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    expect(uploaded.uploadId).toBe(B);
    expect(initialPosterState(COURSE_UPLOADED).uploadId).toBe(A);
  });

  it("POSTER_UPLOAD_NOT_FOUND goes back to the course's previous poster and asks for a new upload", () => {
    const uploaded = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    const next = posterAfterSaveError(uploaded, "POSTER_UPLOAD_NOT_FOUND", COURSE_BUILTIN);
    expect(next).toEqual({ choice: { kind: "builtin", key: "networking" }, uploadId: null, touched: false, unsaved: null });
    expect(fieldsOf(next, true)).toEqual({}); // saving again would leave the previous poster alone
  });

  it("POSTER_UPLOAD_NOT_FOUND keeps the course's own saved upload as the custom option", () => {
    const replaced = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    const next = posterAfterSaveError(replaced, "POSTER_UPLOAD_NOT_FOUND", COURSE_UPLOADED);
    expect(next).toEqual({ choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false, unsaved: null });
  });

  it("POSTER_UPLOAD_NOT_FOUND on a new course goes back to Automatic", () => {
    const next = posterAfterSaveError(posterUploaded(initialPosterState(NEW_COURSE), B), "POSTER_UPLOAD_NOT_FOUND", NEW_COURSE);
    expect(next).toEqual({ choice: AUTOMATIC, uploadId: null, touched: false, unsaved: null });
  });
});

// --- Cancel new image ---------------------------------------------------------------------------------------------

const C = "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f"; // a third upload
const BUILTIN_NETWORKING: PosterChoice = { kind: "builtin", key: "networking" };

describe("cancelling a new image", () => {
  it("A. a new course goes back to Automatic, and the custom option and the unsaved record are gone", () => {
    const state = posterRemoved(posterUploaded(initialPosterState(NEW_COURSE), B));
    expect(state).toEqual({ choice: AUTOMATIC, uploadId: null, touched: false, unsaved: null });
    expect(fieldsOf(state, false)).toEqual({ imageKey: null });
  });

  it("B. a course with a built-in poster gets that poster back, and a plain save leaves the poster alone", () => {
    const state = posterRemoved(posterUploaded(initialPosterState(COURSE_BUILTIN), B));
    expect(state).toEqual({ choice: BUILTIN_NETWORKING, uploadId: null, touched: false, unsaved: null });
    expect(fieldsOf(state, true)).toEqual({});
  });

  it("C. a course with a saved custom poster A gets A back (as the choice and as the custom option)", () => {
    const state = posterRemoved(posterUploaded(initialPosterState(COURSE_UPLOADED), B));
    expect(state).toEqual({ choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false, unsaved: null });
    expect(fieldsOf(state, true)).toEqual({}); // saving now changes nothing: A is still the course's poster
  });

  it("D. a saved custom poster with no new upload has nothing to cancel: nothing changes", () => {
    const state = initialPosterState(COURSE_UPLOADED);
    expect(state.unsaved).toBeNull(); // so the picker does not offer the button
    expect(posterRemoved(state)).toBe(state);
    // Clearing it is an explicit choice of Automatic, which is sent as imageKey null.
    expect(fieldsOf(choosePoster(state, AUTOMATIC), true)).toEqual({ imageKey: null });
  });

  it("a saved poster is never recorded as unsaved, whatever else happens in the form", () => {
    let state = initialPosterState(COURSE_UPLOADED);
    state = choosePoster(state, { kind: "builtin", key: "marketing" });
    state = choosePoster(state, { kind: "upload", uploadId: A });
    expect(state.unsaved).toBeNull();
  });

  it("records the new upload as unsaved, with what the form showed before it", () => {
    const state = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    expect(state.unsaved).toEqual({
      uploadId: B,
      before: { choice: BUILTIN_NETWORKING, uploadId: null, touched: false },
    });
  });

  it("a replacement upload keeps the ORIGINAL poster as 'before', so cancelling still goes back to it", () => {
    const first = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    const second = posterUploaded(first, C);
    expect(second.unsaved).toEqual({ uploadId: C, before: { choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false } });
    expect(posterRemoved(second)).toEqual({ choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false, unsaved: null });
  });

  it("a replacement upload does not bring back the earlier unsaved picture on cancel", () => {
    const state = posterRemoved(posterUploaded(posterUploaded(initialPosterState(NEW_COURSE), B), C));
    expect(state).toEqual({ choice: AUTOMATIC, uploadId: null, touched: false, unsaved: null });
  });

  it("a later choice survives cancelling: only the upload goes", () => {
    const uploaded = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    const later = choosePoster(uploaded, { kind: "builtin", key: "accounting" });
    expect(later.unsaved?.uploadId).toBe(B); // the unsaved upload is still there, just not selected
    const state = posterRemoved(later);
    expect(state).toEqual({ choice: { kind: "builtin", key: "accounting" }, uploadId: null, touched: true, unsaved: null });
    expect(fieldsOf(state, true)).toEqual({ imageKey: "accounting" });
  });

  it("a later choice after a replacement is what the next upload shows as 'before'", () => {
    const first = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    const later = choosePoster(first, { kind: "builtin", key: "accounting" });
    const second = posterUploaded(later, C);
    expect(second.unsaved?.before).toEqual({ choice: { kind: "builtin", key: "accounting" }, uploadId: null, touched: true });
    expect(posterRemoved(second).choice).toEqual({ kind: "builtin", key: "accounting" });
  });

  it("choosing the custom option back after another choice keeps it unsaved until saved", () => {
    let state = posterUploaded(initialPosterState(NEW_COURSE), B);
    state = choosePoster(state, { kind: "builtin", key: "mathematics" });
    state = choosePoster(state, { kind: "upload", uploadId: B });
    expect(state.unsaved?.uploadId).toBe(B);
    expect(posterRemoved(state)).toEqual({ choice: AUTOMATIC, uploadId: null, touched: false, unsaved: null });
  });

  it("cancelling twice is the same as cancelling once", () => {
    const once = posterRemoved(posterUploaded(initialPosterState(COURSE_UPLOADED), B));
    expect(posterRemoved(once)).toBe(once);
  });

  it("cancelling changes only the poster state (it has no way to touch any other field)", () => {
    const state = posterUploaded(initialPosterState(COURSE_BUILTIN), B);
    expect(Object.keys(posterRemoved(state)).sort()).toEqual(["choice", "touched", "unsaved", "uploadId"]);
  });
});

describe("a failed upload and a failed save, with an unsaved upload", () => {
  it("a failed upload changes nothing: no reducer runs, so the saved poster and an earlier unsaved upload stay", () => {
    // The picker calls onUploaded only on success. This is the state a failure leaves behind.
    const before = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    expect(before.unsaved?.uploadId).toBe(B);
    expect(before.unsaved?.before.choice).toEqual({ kind: "upload", uploadId: A });
    expect(fieldsOf(before, true)).toEqual({ posterUploadId: B });
  });

  it("a failed save keeps the unsaved upload, so the retry sends it again and cancelling still works", () => {
    const uploaded = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    for (const code of ["COURSE_CODE_TAKEN", "VALIDATION", "BUSY", "UNKNOWN", "FORBIDDEN", "NOT_FOUND"]) {
      const next = posterAfterSaveError(uploaded, code, COURSE_UPLOADED);
      expect(next).toBe(uploaded);
      expect(next.unsaved?.uploadId).toBe(B);
      expect(fieldsOf(next, true)).toEqual({ posterUploadId: B });
    }
    expect(posterRemoved(uploaded).choice).toEqual({ kind: "upload", uploadId: A });
  });

  it("POSTER_UPLOAD_NOT_FOUND clears the stale unsaved record along with the dead id", () => {
    const uploaded = posterUploaded(initialPosterState(COURSE_UPLOADED), B);
    const next = posterAfterSaveError(uploaded, "POSTER_UPLOAD_NOT_FOUND", COURSE_UPLOADED);
    expect(next.unsaved).toBeNull();
    expect(next).toEqual({ choice: { kind: "upload", uploadId: A }, uploadId: A, touched: false, unsaved: null });
  });
});
