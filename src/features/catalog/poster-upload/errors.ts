/**
 * What can go wrong while receiving and converting an uploaded poster image.
 *
 * The error carries a code and nothing else. Its message is the code itself, and no underlying error is attached,
 * so nothing from the image library (file paths, internal messages, byte offsets) can reach a response or a log
 * by accident. Later steps turn these codes into translated messages for the admin.
 */
export type PosterUploadErrorCode =
  /** More than 3 MiB. */
  | "TOO_LARGE"
  /** Not a JPEG, PNG or WebP, or an animated image. */
  | "UNSUPPORTED_TYPE"
  /** Empty, damaged or cut off. */
  | "UNREADABLE"
  /** Smaller than 640 x 360 once rotated the right way up. */
  | "TOO_SMALL"
  /** More than 8000 pixels on a side, or more than 25 megapixels in total. */
  | "DIMENSIONS_TOO_LARGE"
  /** The server is already converting as many images as it should. Retryable. */
  | "BUSY"
  /** Anything unexpected inside the converter. */
  | "PROCESSING_FAILED";

export class PosterUploadError extends Error {
  public readonly code: PosterUploadErrorCode;

  constructor(code: PosterUploadErrorCode) {
    super(code);
    this.name = "PosterUploadError";
    this.code = code;
  }
}

export function isPosterUploadError(error: unknown): error is PosterUploadError {
  return error instanceof PosterUploadError;
}
