/**
 * Picks a photo: `camera` opens the camera (`capture="environment"`), otherwise Photos. Uses a
 * throwaway `<input type="file">`, which is what works reliably in an iOS home-screen app. Resolves
 * null when the owner cancels. The file's `type` isn't trusted (HEIC often comes with none).
 */
export function pickPhoto(camera: boolean): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    if (camera) input.setAttribute('capture', 'environment')
    input.style.display = 'none'
    let done = false
    const finish = (f: File | null) => {
      if (done) return
      done = true
      // Reset, so picking the same photo again still fires change.
      input.value = ''
      input.remove()
      resolve(f)
    }
    input.addEventListener('change', () => finish(input.files?.[0] ?? null))
    // `cancel` exists only on newer browsers (iOS 17+). On older iOS a cancelled picker fires
    // nothing, so this promise just never resolves; the screen stays usable (the buttons work
    // again on the next tap, as each tap makes a new input).
    input.addEventListener('cancel', () => finish(null))
    document.body.append(input)
    input.click()
  })
}
