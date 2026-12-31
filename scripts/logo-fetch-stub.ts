/** SANDBOX storage for logo files: a fictional-host fixture URL (.test / .example) stands for an object in our bucket and reads
 *  as a 1x1 PNG; a path containing "broken" reads as text. A real storage URL shape (/storage/v1/) and every other URL go to
 *  the real reader. Import for its side effect. */
import { logoStorage } from "../lib/branding/logo-readable"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
const real = logoStorage.read
logoStorage.read = async (url: string, brokerageId: string | null) =>
  /^https:\/\/[a-z0-9.-]+\.(test|example)\/(?!storage\/v1\/)[^?#]*\.(png|jpe?g|svg)$/i.test(url)
    ? url.includes("broken") ? Buffer.from("not an image") : PNG
    : real(url, brokerageId)
