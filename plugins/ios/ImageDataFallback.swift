import Foundation

private enum NearryImageImportError: Error {
  case unreadableRepresentation
}

/// Retain the original bytes when possible. Retry representations of this same
/// user-selected item only; never request access to the rest of the library.
internal func nearryLoadImageData(
  identifiers: [String],
  loadData: (String) async throws -> Data,
  isReadable: (Data) -> Bool,
  loadDecodedImage: () async throws -> Data
) async throws -> Data {
  var visited = Set<String>()
  for identifier in identifiers where visited.insert(identifier).inserted {
    try Task.checkCancellation()
    do {
      let data = try await loadData(identifier)
      if !data.isEmpty && isReadable(data) {
        return data
      }
    } catch is CancellationError {
      throw CancellationError()
    } catch {
      // An advertised JPEG/HEIC representation may be unavailable even though
      // another representation of the selected photo can still be loaded.
    }
  }
  try Task.checkCancellation()
  let decoded = try await loadDecodedImage()
  guard !decoded.isEmpty && isReadable(decoded) else {
    throw NearryImageImportError.unreadableRepresentation
  }
  return decoded
}
