import { supabase } from './supabaseClient.js';

/**
 * Center-crop & resize a gallery image file on an offscreen canvas to 256x256
 * so avatars upload fast and stay crisp in circular frames.
 */
export function compressImageFile(file, size = 256, quality = 0.84) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode selected image.'));
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - minSide) / 2);
        const sy = Math.floor((img.height - minSide) / 2);

        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        canvas.toBlob(
          (blob) => {
            resolve({
              blob,
              dataUrl,
              mimeType: blob?.type || 'image/jpeg',
            });
          },
          'image/webp',
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Upload an already-cropped avatar Blob/DataURL to Supabase Storage bucket `avatars`.
 * Falls back cleanly to a compact compressed Data URL if storage upload fails.
 */
export async function uploadCroppedAvatarBlob(blob, dataUrl, userId = null) {
  if (!supabase || !userId || !blob) {
    return dataUrl;
  }

  try {
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('avatars')
      .upload(path, blob, {
        contentType: blob.type || 'image/jpeg',
        upsert: true,
      });

    if (uploadErr) {
      return dataUrl;
    }

    const { data: pub } = supabase.storage.from('avatars').getPublicUrl(path);
    return pub?.publicUrl || dataUrl;
  } catch {
    return dataUrl;
  }
}

/**
 * Upload compressed gallery avatar to Supabase Storage bucket `avatars`.
 * Falls back cleanly to a compact compressed Data URL if storage upload fails.
 */
export async function uploadProfileAvatar(file, userId = null) {
  const { blob, dataUrl } = await compressImageFile(file, 256, 0.82);
  return uploadCroppedAvatarBlob(blob, dataUrl, userId);
}
