# Bundled image analysis dependencies

These files are loaded from the extension package. Sources and transformations are listed below.

- Tesseract.js 6.0.1 from npm, browser and worker builds with corresponding license notices. Tesseract.js-core 6.1.2 SIMD LSTM WebAssembly build. See LICENSE and TESSERACT-LICENSE.md.
- English language data from @tesseract.js-data/eng 1.0.0, 4.0.0_best_int/eng.traineddata.gz.
- TensorFlow.js 4.22.0 browser build from @tensorflow/tfjs. ImageNet labels exported in index order from @tensorflow-models/mobilenet 2.1.1, Copyright 2019 Google LLC.
- Google MobileNet v1, alpha 0.25, input 224. Original model and weights at https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.25_224/model.json . Combined all 55 weight shards in manifest order into weights.bin and rewrote the manifest paths accordingly.

Apache License 2.0 text is included in LICENSE. The browser bundles retain their third-party notices.
