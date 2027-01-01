import Foundation

private enum FixtureError: Error { case unavailable }

@main
struct ImageDataFallbackTests {
  static func main() async throws {
    let original = Data([1, 2, 3])
    let readable: (Data) -> Bool = { $0 == original }

    var attempts: [String] = []
    var decodedCalls = 0
    let retained = try await nearryLoadImageData(
      identifiers: ["public.jpeg", "public.heic"],
      loadData: { type in attempts.append(type); return original },
      isReadable: readable,
      loadDecodedImage: { decodedCalls += 1; return original }
    )
    precondition(retained == original && attempts == ["public.jpeg"] && decodedCalls == 0)
    print("PASS readable original bytes are preserved")

    attempts = []
    let alternate = try await nearryLoadImageData(
      identifiers: ["public.jpeg", "public.jpeg", "public.heic", "public.image"],
      loadData: { type in
        attempts.append(type)
        if type == "public.jpeg" { throw FixtureError.unavailable }
        return original
      },
      isReadable: readable,
      loadDecodedImage: { decodedCalls += 1; return original }
    )
    precondition(alternate == original && attempts == ["public.jpeg", "public.heic"] && decodedCalls == 0)
    print("PASS unavailable JPEG retries another advertised format without duplicate loads")

    attempts = []
    let generic = try await nearryLoadImageData(
      identifiers: ["public.heic", "public.png", "public.image"],
      loadData: { type in
        attempts.append(type)
        return type == "public.image" ? original : Data([0])
      },
      isReadable: readable,
      loadDecodedImage: { decodedCalls += 1; return original }
    )
    precondition(generic == original && attempts == ["public.heic", "public.png", "public.image"] && decodedCalls == 0)
    print("PASS corrupt representations are rejected before trying the generic image")

    let decoded = try await nearryLoadImageData(
      identifiers: ["public.jpeg", "public.heic"],
      loadData: { _ in throw FixtureError.unavailable },
      isReadable: readable,
      loadDecodedImage: { decodedCalls += 1; return original }
    )
    precondition(decoded == original && decodedCalls == 1)
    print("PASS all data representations failing uses the decoded image once")

    do {
      _ = try await nearryLoadImageData(
        identifiers: ["public.jpeg"],
        loadData: { _ in throw FixtureError.unavailable },
        isReadable: readable,
        loadDecodedImage: { throw FixtureError.unavailable }
      )
      preconditionFailure("Unavailable cloud image must not be reported as success")
    } catch FixtureError.unavailable {}
    print("PASS unavailable image fails cleanly when no readable representation exists")

    do {
      _ = try await nearryLoadImageData(
        identifiers: [], loadData: { _ in original },
        isReadable: { _ in true }, loadDecodedImage: { Data() }
      )
      preconditionFailure("Empty decoded data must not be returned")
    } catch {}
    print("PASS empty decoded image is rejected")

    let before = decodedCalls
    do {
      _ = try await nearryLoadImageData(
        identifiers: ["public.jpeg", "public.png"],
        loadData: { _ in throw CancellationError() },
        isReadable: readable,
        loadDecodedImage: { decodedCalls += 1; return original }
      )
      preconditionFailure("Cancellation must stop the loader")
    } catch is CancellationError {}
    precondition(decodedCalls == before)
    print("PASS cancellation does not trigger another image load")
  }
}
