# DogSense AI

Aplicación web para revisar señales corporales y acústicas en vídeos, fotos y cámara. La versión 0.34 incorpora lectura contextual opcional de secuencias, una narración de conducta y ajustes para reducir el trabajo del entorno.

## Uso

1. Abre la aplicación por HTTPS y entra en **Observar**. Importa un archivo o elige uno de los vídeos de ejemplo. Los originales se guardan en el diario local si el navegador dispone de espacio. En el informe puedes hacer preguntas sobre el vídeo y volver a abrir las respuestas guardadas junto a esa grabación.
2. En la pantalla previa al análisis se pueden activar los modelos corporales, acústicos y del entorno. El análisis acústico y el detector independiente del entorno están desactivados inicialmente. Las descargas iniciales aproximadas son 36 MB para el detector visual, 51 MB para el corporal, 155 MB para el entorno y 7,5 MB para el acústico, además de las bibliotecas de ejecución. El modelo del entorno se guarda en la caché del navegador cuando hay espacio y puede desactivarse.
3. Para estudiar una reacción rápida, elige un tramo corto. El análisis completo distribuye hasta 120 muestras por el vídeo. Los intervalos largos pueden omitir sucesos rápidos.
4. Si el detector no encuentra un perro pequeño, pausa en un fotograma claro y usa **Marcar perro en un fotograma**. Dibuja un recuadro. Si el informe tiene huecos, **Marcar perro y repetir** permite volver al vídeo. Se analizarán hasta 120 segundos desde la marca. El seguimiento manual puede perderse con cambios de perspectiva u oclusiones. Marca de nuevo para analizar otro tramo.
5. En el informe selecciona la trayectoria si aparecen varios perros. Abre muestras, revisa el recuadro y los puntos corporales, y guarda correcciones con su segundo. El diario conserva las correcciones y permite exportar el informe y las muestras en JSON.
6. Si un mismo perro aparece con varios identificadores, abre **Unir fragmentos del mismo perro** y selecciona sus fragmentos después de revisar las muestras. La unión se puede deshacer. En **Anotar un estímulo** puedes marcar un patinete, bicicleta u otro objeto y reanalizar el vídeo para aumentar el muestreo cerca de ese instante.

El informe comienza con una narración breve y el número de muestras donde se localizó al perro. Las observaciones de una sola muestra se identifican como tales. Si hay varias trayectorias, **Comparar perros detectados** permite revisar sus lecturas y elegir una. **Ver los momentos de la narración** muestra las imágenes que respaldan cada frase. **Escuchar narración** utiliza una voz española local cuando el navegador la ofrece. El nombre del perro se puede personalizar por trayectoria. Los informes compatibles anteriores se pueden abrir desde el diario. Para obtener las nuevas detecciones y estimaciones de movimiento hay que volver a analizar el vídeo.

El procesamiento es local salvo que actives expresamente la interpretación contextual con IA. Consulta [la configuración del servidor](docs/interpretacion-contextual.md). Las bibliotecas y los modelos se descargan de servicios externos. Los vídeos de ejemplo se descargan desde Wikimedia Commons al seleccionarlos. Las anotaciones se guardan localmente y no entrenan los modelos automáticamente. Conserva una copia de los originales importantes porque el navegador puede liberar espacio y borrar datos locales.

## Plan de observación

El catálogo se organiza en casa y descanso, paseos y entorno, relaciones, juego y aprendizaje, y cuidados y autonomía. Se puede buscar y omitir rutinas. El perfil longitudinal reúne notas y estimaciones por perro. Las recomendaciones priorizan registros pendientes, situaciones poco cubiertas y señales que merecen contexto. Las situaciones con riesgo comunicado se pausan.

Para personalizar, sube vídeos desde el plan o vincúlalos desde el informe. Indica el día y, si lo sabes, el entorno, la compañía, la correa y el momento del día. En un informe vinculado puedes consultar días anteriores de la misma rutina y condiciones. Puedes confirmar visualmente una trayectoria como perteneciente al perro y usar sus colores como referencia para revisar otros vídeos. La iluminación y el fondo pueden alterar el parecido.

Las preguntas sobre un vídeo y sus respuestas quedan vinculadas al original en el diario local de ese navegador. Para responder con IA se envían la pregunta, hasta cuatro intercambios anteriores y un máximo de 12 fotogramas al servidor que se configure.

El perfil adapta comparaciones y propuestas a los registros disponibles. El detector y sus pesos permanecen fijos. Más vídeos pueden ampliar el historial y mejorar la cobertura del contexto, pero no garantizan una mejor detección o identidad. Consulta [el método del perfil](docs/plan-personalizado.md).

En **Plan** se pueden crear perfiles separados y elegir pequeñas observaciones de descanso, paseo, interacción, juego, vuelta a la calma, ausencias habituales, encuentros, sonidos y comida. Cada propuesta incluye una duración orientativa y pautas de seguridad. Las sugerencias se pueden omitir o volver a incluir y se adaptan a la etapa de vida y a las notas del propietario.

Graba o importa un vídeo desde una propuesta y añade, si quieres, la fecha, el contexto y lo que observaste. También puedes vincular un vídeo del diario o editar su situación desde el informe. Los vídeos existentes permanecen disponibles al quitar el vínculo. Las notas del propietario se muestran por separado de las estimaciones del modelo.

Como punto de partida se sugieren dos días para varias rutinas y tres para paseos. Son objetivos de recopilación, sin validez diagnóstica establecida. La comparación usa días declarados distintos y muestras con puntos corporales revisables. Los vídeos sin analizar, sin fecha o con señales insuficientes quedan pendientes. Cuando hay varios perros, selecciona una trayectoria antes de contar el registro. Las copias idénticas de hasta 64 MB se detectan mediante una huella local.

La aplicación ofrece preguntas para interpretar las escenas y comparar notas. No identifica clínicamente el miedo, la agresividad ni la ansiedad. No provoques encuentros ni prolongues ausencias para grabar. Si observas angustia o riesgo de mordida, evita repetir la situación y busca orientación profesional. Los perfiles y registros se guardan en IndexedDB en este navegador. La aplicación no sincroniza estos datos entre dispositivos.

## Criterios de observación

En **Plan** abre **Perfil de criterios observables** para revisar dimensiones, fuentes y registros. Las medidas opcionales permiten indicar una conducta concreta, oportunidades, contexto y tiempo hasta retomar una actividad. También hay propuestas para señales ya conocidas y cuidados habituales aceptados por el perro.

En el informe de vídeo, **Medidas observables** muestra recuentos de muestras evaluables y permite abrir momentos de apoyo. Las marcas temporales requieren una referencia previa estable y muestras posteriores próximas para describir cambios posturales. Las medidas se pueden exportar junto con el informe. Los criterios son experimentales y no ofrecen puntuaciones clínicas ni de personalidad validadas.

La bibliografía, definiciones, umbrales y validación pendiente se detallan en [criterios de observación](docs/criterios.md). La guía de la aplicación enlaza los estudios originales.

## Interpretación y límites

- YOLOX-S localiza perros y personas. Si no se puede cargar, la aplicación intenta usar COCO-SSD. Se buscan recortes cuando faltan detecciones y se comprueba la repetición y apariencia de candidatos débiles. Los identificadores son trayectorias temporales y pueden cambiar con movimientos bruscos u oclusiones. Los recuadros discontinuos indican candidatos sin confirmar.
- RTMPose AP-10K estima 17 puntos corporales. El modelo no incluye orejas, párpados, mirada exacta ni movimiento completo de la cola. Las reglas son heurísticas de imagen en dos dimensiones.
- Si se selecciona un perro manualmente, un comparador de regiones de imagen intenta seguirlo. La marca es una indicación humana. Una coincidencia visual puede corresponder al fondo o a otro objeto.
- Las sugerencias de atención requieren señales repetidas. La coincidencia con sonidos cercanos no confirma reactividad. Un ladrido puede proceder de otro animal. La perspectiva afecta a las distancias aparentes. La aplicación no confirma emociones, intención, diagnósticos clínicos ni tensión de la correa.
- La narración se construye con reglas sobre señales observadas, sin enviar vídeos a un servicio de generación de texto. Se estima el movimiento del fondo mediante correspondencias a varias escalas, incluyendo giros y cambios moderados de tamaño. Cuando falta postura, se pueden describir cambios repetidos en la separación aparente con personas u otros perros. La perspectiva afecta a esas distancias y no permite identificar quién se movió. Si falta evidencia, se comunica la limitación.
- El detector del entorno propone objetos mediante OWL-ViT. Examina hasta 40 muestras y da prioridad a marcas y cambios de movimiento. Puede confundir un patinete con una bicicleta o pasar por alto objetos pequeños. Una coincidencia temporal con un salto o cambio de orientación solo sugiere una posible relación. Las reglas de salto requieren elevación y descenso del tronco, cambio en las patas delanteras y compensación de cámara. Son heurísticas sin validación clínica.
- YAMNet clasifica fragmentos de audio alrededor de cada muestra. La decodificación local se limita a archivos de 80 MB y 10 minutos. Si falla, la parte visual sigue disponible y el informe indica la limitación.
- Las puntuaciones y umbrales no son probabilidades clínicas. Se necesitan más vídeos autorizados, anotaciones independientes y pruebas con distintos perros y condiciones para medir precisión.

## Ejemplos y atribución

- [Angry dog](https://commons.wikimedia.org/wiki/File:Angry_dog.webm), Nicholas Gemini, CC BY-SA 3.0. Vídeo de 59 segundos con cámara móvil y baja resolución.
- [Goldendoodle and Black Lab puppies play fighting in slow motion](https://commons.wikimedia.org/wiki/File:Goldendoodle_and_Black_Lab_puppies_play_fighting_in_slow_motion.webm), Tim Sweet, CC BY-SA 3.0. Interacción entre dos perros, 72 segundos, sin audio.
- La guía incluye enlaces externos a sesiones de reactividad en YouTube. Para importar una sesión externa se necesita un archivo cuya utilización esté permitida.

Los originales de Wikimedia se conservan sin modificaciones. Se mantienen los créditos y enlaces de licencia en la aplicación.

## Desarrollo

El proyecto es estático y no requiere compilación. Sirve la carpeta mediante HTTPS o localhost.

    python3 -m http.server 8000
    npm test

Las pruebas unitarias cubren muestreo, seguimiento, decodificación YOLOX, señales, comparaciones temporales, anotaciones y características acústicas. Para comprobar los modelos ONNX reales, instala onnxruntime-web 1.22.0 en un entorno de desarrollo y ejecuta npm run test:models con las variables DOGSENSE_POSE_ONNX y DOGSENSE_YAMNET_ONNX apuntando a los archivos ONNX. DOGSENSE_ORT_MODULE y DOGSENSE_WASM_DIR permiten indicar rutas externas.

La base IndexedDB dogsense-recordings conserva perfiles, clips y borradores. Las notas históricas de localStorage siguen disponibles en el diario.

## Modelos y atribución

- [YOLOX de Megvii](https://github.com/Megvii-BaseDetection/YOLOX), código Apache-2.0. El modelo YOLOX-S se obtiene de un [espejo con revisión fijada](https://huggingface.co/skillsafe-ai/yolox-s/tree/c8b79235d7c82ebc57cd6a26b29b1f59f4f08dd9) y se comprueba su SHA-256 frente al archivo de la publicación original. Revisa las condiciones de los pesos antes de una distribución comercial.
- [TensorFlow.js COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd), Apache-2.0, como alternativa.
- [MMPose](https://github.com/open-mmlab/mmpose), RTMPose AP-10K y [AP-10K](https://github.com/AlexTheBad/AP-10K). Código MMPose Apache-2.0 y conjunto AP-10K CC BY 4.0 según sus autores. Los pesos se obtienen del [espejo de RTMPose](https://huggingface.co/Tau-J/RTMPose), con revisión y SHA-256 fijados.
- [YAMNet de TensorFlow](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet), Apache-2.0. Conversión ONNX de [audiojs](https://huggingface.co/audiojs/yamnet), con revisión y SHA-256 fijados. La extracción de características sigue TensorFlow y [audiojs/neural](https://github.com/audiojs/neural), Apache-2.0. Etiquetas de [AudioSet](https://research.google.com/audioset/) según sus condiciones.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) y [fflate](https://github.com/101arrowz/fflate), MIT.
- [OWL-ViT](https://github.com/google-research/scenic/tree/main/scenic/projects/owl_vit) y [modelo ONNX de Xenova](https://huggingface.co/Xenova/owlvit-base-patch32), con revisión y SHA-256 fijados. Los textos de búsqueda usan tokens precomputados del modelo.

