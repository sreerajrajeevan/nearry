import * as ImagePicker from "expo-image-picker";
import { photoImportError } from "../utils/photoImportError";

/** Preserve the system picker and its cancellation result on every platform. */
export async function pickLibraryImage(
  options: ImagePicker.ImagePickerOptions,
) {
  try {
    return await ImagePicker.launchImageLibraryAsync(options);
  } catch (error) {
    throw photoImportError(error);
  }
}
