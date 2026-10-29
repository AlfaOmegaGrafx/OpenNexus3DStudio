/**
 * A Gaussian avatar is built from a head-turn video and a body picture or video.
 * The head video is sampled into stills. Those stills, plus the body picture,
 * go to the multi-photo splat already in this product.
 */

export function gaussianResultUrl(task) {
  const piles = [task?.result, task?.result?.result, task?.result?.outputs];
  const keys = ['output_splat_path', 'splat_url', 'downloadUrl', 'file_url', 'modelUrl', 'output_path'];
  for (const pile of piles) {
    if (!pile || typeof pile !== 'object') continue;
    for (const key of keys) {
      const value = pile[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return '';
}

export function gaussianSplatModel(frameCount) {
  return frameCount > 1 ? 'worldmirror2_reconstruct' : 'triposplat_image_to_splat';
}

/**
 * @param {HTMLVideoElement} video
 * @param {number} count
 * @returns {Promise<Blob[]>}
 */
export async function sampleVideoFrames(video, count = 6) {
  const total = Math.max(1, Math.min(8, count));
  const duration = Number(video.duration) > 0 ? video.duration : 1;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const frames = [];
  for (let i = 0; i < total; i += 1) {
    video.currentTime = (duration * (i + 0.5)) / total;
    await new Promise((resolve) => {
      video.onseeked = () => resolve();
    });
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (blob) frames.push(blob);
  }
  return frames;
}

/**
 * @param {File} file
 * @param {number} [count]
 */
export async function framesFromVideoFile(file, count = 6) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('The video could not be read.'));
    });
    return sampleVideoFrames(video, count);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @param {{
 *   createAndStartTask: (task: object) => Promise<unknown>,
 *   bodyImage?: File|Blob|null,
 *   bodyVideo?: File|null,
 *   headVideo?: File|null,
 * }} input
 */
export async function startGaussianAvatar({
  createTask,
  startTask,
  bodyImage = null,
  bodyVideo = null,
  headVideo = null,
}) {
  if (!headVideo) throw new Error('A head-turn video is required.');
  if (!bodyImage && !bodyVideo) throw new Error('A body picture or body video is required.');
  const headFrames = await framesFromVideoFile(headVideo, 6);
  const bodyFrames = bodyVideo ? await framesFromVideoFile(bodyVideo, 4) : [];
  const primary = bodyImage || bodyFrames[0];
  if (!primary) throw new Error('The body picture could not be read.');
  const references = [
    ...(bodyImage ? bodyFrames : bodyFrames.slice(1)),
    ...headFrames,
  ];
  const files = references.map((blob, index) => (
    blob instanceof File ? blob : new File([blob], `gaussian-frame-${index}.jpg`, { type: 'image/jpeg' })
  ));
  const imageFile = primary instanceof File
    ? primary
    : new File([primary], 'gaussian-body.jpg', { type: primary.type || 'image/jpeg' });
  const taskData = {
    type: 'image-to-splat',
    prompt: 'Gaussian avatar',
    imageFile,
    options: {
      output_format: 'ply',
      model_preference: gaussianSplatModel(1 + files.length),
      reference_image_files: files,
    },
  };
  const task = createTask(taskData);
  if (task?.id && startTask) await startTask(task.id);
  return task;
}
