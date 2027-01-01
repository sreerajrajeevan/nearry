/** Avoid exposing native file-provider diagnostics in the photo selection UI. */
export function photoImportError(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /failed to read picked image|cannot load representation|failedcreatinguiimage/i.test(
      message,
    )
  ) {
    return new Error(
      "Couldn't load this photo. If it's stored in iCloud, open it in Photos to finish downloading, then try again. You can also choose another photo.",
    );
  }
  return error;
}
