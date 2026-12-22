# DogSense AI

Aplicación web local para observar señales caninas en vídeos, fotografías y cámara en directo. La versión 0.25 incorpora estimación corporal experimental, clasificación acústica opcional y un diario con guardado incremental.

## Uso

1. Abre la aplicación mediante HTTPS. En desarrollo también funciona en localhost.
2. En **Observar**, elige contexto y activa los modelos corporal y acústico si quieres utilizarlos. Sus descargas iniciales son de unos 51 MB y 7,5 MB, respectivamente. La cámara y el micrófono solicitan permisos del navegador.
3. Graba, termina y pulsa **Analizar resultado**, o importa un archivo. Los originales se guardan en el diario antes del análisis. La grabación de sonido es opcional.
4. Consulta las fases, marca estímulos y añade una revisión humana si lo deseas. El diario permite abrir, descargar y volver a analizar originales.

Los vídeos y las fotos se procesan en el dispositivo. La aplicación descarga bibliotecas y modelos desde servicios externos. La disponibilidad del almacenamiento local depende del navegador y del espacio libre. Conserva una copia descargada de los originales importantes. Si una grabación se interrumpe, el diario intenta recuperar sus fragmentos, cuyo formato puede requerir reparación externa.

## Método y límites

- COCO-SSD localiza cajas de perros y personas. El seguimiento asigna identificadores temporales mediante solapamiento y distancia. No identifica perros individuales.
- RTMPose AP-10K estima 17 puntos corporales sobre recortes de las detecciones. El modelo no incluye orejas, párpados, mirada exacta ni movimiento de la cola. Las reglas de orientación son heurísticas en dos dimensiones y requieren revisión.
- Las fases agrupan señales repetidas de una misma trayectoria. Las comparaciones próximas a estímulos anotados describen cambios y retornos aproximados de la configuración estimada. No demuestran causalidad.
- YAMNet clasifica fragmentos de audio de vídeos en el dispositivo. Los sonidos son candidatos y no se atribuyen al perro. La decodificación de audio depende del formato y se limita a vídeos de hasta 80 MB y 180 segundos. Si falla, la parte visual sigue disponible.
- Se muestrean hasta 120 imágenes repartidas por todo el vídeo. Los intervalos largos pueden impedir el seguimiento continuo. Los vídeos sin duración conocida se procesan durante la reproducción, con un límite de 3600 muestras.
- La iluminación, el detalle, las oclusiones y la perspectiva afectan a las estimaciones. Las reglas y umbrales aún carecen de validación con vídeos etiquetados de Mica. La aplicación no diagnostica estados emocionales ni enfermedades.

## Desarrollo

El proyecto es estático y no requiere compilación. Sirve la carpeta mediante HTTPS o un servidor local.

    python3 -m http.server 8000
    npm test

Los módulos de percepción, almacenamiento, interfaz y análisis se mantienen separados. Las pruebas unitarias cubren seguimiento, señales, comparaciones temporales, criterios de abstención y características acústicas. Para validar precisión hacen falta vídeos autorizados con anotaciones independientes, incluyendo ausencia de perro, oclusiones, varios perros y movimiento de cámara.

La base IndexedDB dogsense-recordings conserva la colección clips anterior y añade drafts y chunks para recuperación. Las notas históricas de localStorage siguen disponibles en el diario.

## Modelos y atribución

- [TensorFlow.js COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd), Apache-2.0.
- [MMPose](https://github.com/open-mmlab/mmpose), RTMPose AP-10K y [AP-10K](https://github.com/AlexTheBad/AP-10K). Código MMPose Apache-2.0, conjunto AP-10K CC BY 4.0 según sus autores. Los pesos se obtienen del [espejo de RTMLib](https://huggingface.co/Tau-J/RTMPose), con revisión y SHA-256 fijados.
- [YAMNet de TensorFlow](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet), Apache-2.0. Conversión ONNX de [audiojs](https://huggingface.co/audiojs/yamnet), revisión y SHA-256 fijados. La extracción de características sigue el método de TensorFlow y [audiojs/neural](https://github.com/audiojs/neural), Apache-2.0. Etiquetas de [AudioSet](https://research.google.com/audioset/) según sus condiciones.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) y [fflate](https://github.com/101arrowz/fflate), MIT.

Revisa las condiciones de todos los modelos y datos antes de una distribución comercial.

## Comprobaciones

Las pruebas unitarias se ejecutan con npm test. Para comprobar los modelos reales, instala onnxruntime-web 1.22.0 en un entorno de desarrollo y ejecuta npm run test:models con las variables DOGSENSE_POSE_ONNX y DOGSENSE_YAMNET_ONNX apuntando a los archivos ONNX. Si utilizas un módulo o directorio WASM externo, establece también DOGSENSE_ORT_MODULE y DOGSENSE_WASM_DIR.

La verificación de esta versión incluyó inferencia real de ambos modelos y pruebas de escritorio con Chromium, cámara simulada y un vídeo público de prueba. Se comprobaron grabación, recuperación del diario, análisis de vídeo y reproducción del informe. Estas pruebas no establecen precisión clínica ni sustituyen las pruebas en Safari de iPhone.
