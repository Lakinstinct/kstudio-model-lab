// SHA-256 pins for every weight file this lab can actually load. A row without a pin cannot run.
export const PINS = {
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite':
    '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  'https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx':
    '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  'https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar_int8.onnx':
    '321aa5a6afabf7ecc46a3d06bfab2b579dc96eb5c3be7edd365fa04502ad9294',
  'https://huggingface.co/onnx-community/modnet-webnn/resolve/6af52070d14deafc5e55ce6cc4d752a322cdff76/onnx/model_quantized.onnx':
    '92e49898c3e05a6d7a944fc67a8cb87c4aad754ffb6ebd949528c7d1105fee3a',
  'https://huggingface.co/onnx-community/modnet-webnn/resolve/6af52070d14deafc5e55ce6cc4d752a322cdff76/onnx/model.onnx':
    '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
  'https://huggingface.co/onnx-community/ISNet-ONNX/resolve/3fe6e3db3e32c69aadde61fe388ddb1a0574440c/onnx/model_quantized.onnx':
    '9f5c5fa3ccc771612d5290a648f055f94a4fa4ce289c6b3df7258e7e10e87a42',
  'https://huggingface.co/anyisalin/migan-onnx/resolve/main/onnx/model.onnx':
    '6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b',
  'https://huggingface.co/vietserve/lumawb/resolve/main/lumawb.onnx':
    'd84ac8d42752428d46b8d67ccc6f4113f184d6ec1c2ddba419b13650f840361e',
  'https://huggingface.co/RekluzLabs/realesrgan_anime6b.onnx/resolve/main/realesrgan_anime6b.onnx':
    '45bd54934aeabe8df744c8fdacb9e8846c9b55cb4e60c499db77405d1625a667',
  'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx':
    'd2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9',
  'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx':
    '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b',
  'https://huggingface.co/withoutbg/withoutbg-openweights-onnx/resolve/main/withoutbg-open-weights.onnx':
    'cd40bdd56770b78e9a3593aa6dbbd28cf20ed4f6861c3a1644504d585ea3e4fd',
  'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx':
    'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402',
  'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx':
    'a6648479275dfd0ede0f3a8abc20aa5c437b394681b05e5af6d268250aaf40f3',
  'https://huggingface.co/bukuroo/RealESRGAN-ONNX/resolve/main/real-esrgan-x4plus-128.onnx':
    '6a6f4a3d58553d40fdd443d9e5f4b2deb9b52bef1ec2947700fc2167ac876c7d',
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task':
    '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  'https://huggingface.co/withoutbg/withoutbg-openweights-onnx/resolve/main/withoutbg-open-weights-stroke-edit.onnx':
    '84851c63c6ceb9946749039cc0df74f39eacbf52e9961031e6db63abec2e34df',
  'https://huggingface.co/PramaLLC/BEN2/resolve/main/BEN2_Base.onnx':
    '22cea62108ff53b7ccc20f7a008bf30494228d84b1687f29ecbe76936a998101',
  'https://huggingface.co/onnx-community/BiRefNet-ONNX/resolve/main/onnx/model_fp16.onnx':
    '3654c741eb80bd926ada8fed1713b506ccf8d30eb1f6487e87eb9f234f33df09',
  'https://huggingface.co/onnx-community/BiRefNet-portrait-ONNX/resolve/main/onnx/model_fp16.onnx':
    '4c05930c0b6f1418d02eb1de81c46fe37638ba54f5a93adeb5c674521db10110',
  'https://huggingface.co/jellybox/u2net-human-seg/resolve/f5c523ea3d391bf2f366ba98a84b280b6bd23c61/u2net-human-seg_320.onnx':
    '01eb6a29a5c4d8edb30b56adad9bb3a2a0535338e480724a213e0acfd2d1c73c',
  'https://huggingface.co/jellybox/u2net/resolve/b8b2ea0e632dadabd925c166c39b8f06be0a5031/u2net_320.onnx':
    '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491',
  'https://huggingface.co/withoutbg/withoutbg-openweights-onnx/resolve/main/birefnet-general.onnx':
    '28c988df0383b7c9925139b7aa012c33ce750e8552bd75a628346096acb4c0bb',
  'https://huggingface.co/sprited/birefnet-toonout-onnx/resolve/main/birefnet-toonout-fp16.onnx':
    '213a8a98ee426ef8f02d247eb5a5a9889359e37c2e1e7e31e282d61034d08a83',
  'https://huggingface.co/emrikol/birefnet-matting-onnx/resolve/main/birefnet-matting.onnx':
    'f0843e38f6a4e88efc8c5fad4178ad7ed6c818346ce12f82e7b579324fe7e0c5',
  'https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx':
    '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6',
  'https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx':
    '75da6c8d2f8096ec743d071951be73b4a8bc7b3e51d9a6625d63644f90ffeedb',
  'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0/eng.traineddata.gz':
    'ed350f3752f81ee8f38769edc14d92d997dababe23b565c59879372cc46a2468',
  'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_best/eng.traineddata.gz':
    '341ff75b44432480cf6cab965c3e7c23fae4de240dfb49fa9604e6008f95a708',
};

export const RAPIDOCR_URLS = {
  det: 'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx',
  rec: 'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx',
};

export const TESSERACT_URLS = {
  fast: 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0/eng.traineddata.gz',
  best: 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_best/eng.traineddata.gz',
};

export function pinFor(model) {
  if (model.kind === 'tesseract')
    return PINS[TESSERACT_URLS[model.traineddata || 'fast']] || null;
  if (model.id === 'rapidocr')
    return PINS[RAPIDOCR_URLS.det] && PINS[RAPIDOCR_URLS.rec] ? 'multi' : null;
  if (!model.url) return null;
  return PINS[model.url] || null;
}
