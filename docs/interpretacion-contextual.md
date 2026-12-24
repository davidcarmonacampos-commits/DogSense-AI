# Interpretación contextual

DogSense combina detección y seguimiento visual locales con una lectura opcional de secuencias mediante un modelo de visión. La lectura local utiliza reglas experimentales de movimiento. La lectura contextual compara hasta tres ventanas de cuatro fotogramas, con marcas del propietario si existen.

## Qué puede aportar

La lectura contextual intenta describir la relación espacial entre el perro, la persona y los objetos visibles. Busca cambios de postura y ritmo antes y después de un momento. Una correa visible puede parecer floja o tirante. La tensión no identifica quién la generó. Una coincidencia con un patinete no demuestra que sea la causa de la reacción.

Los resultados son hipótesis para revisar. El modelo puede confundir perros, objetos y perspectivas. La falta de un evento en los fotogramas elegidos no demuestra que no ocurriera. Para estudiar una reacción rápida, marca el instante y usa un tramo corto. No provoques encuentros ni prolongues situaciones de malestar para grabar.

## Configuración en un ordenador

1. Instala Node.js 20 o posterior.
2. Configura `OPENAI_API_KEY` en el entorno del servidor mediante tu gestor de secretos. Nunca incluyas la clave en el código, el navegador o el repositorio.
3. Ejecuta `npm run serve:coach` desde la carpeta del proyecto.
4. Abre `http://127.0.0.1:8787` en ese ordenador. En **Observar**, importa el vídeo y abre **Interpretación contextual con IA**.
5. Comprueba la conexión y activa **Enviar fotogramas de este vídeo para interpretarlos** antes de analizar.

También puedes abrir un informe terminado, elegir la trayectoria y usar **Interpretar esta trayectoria con IA** sin repetir el análisis local. Si el detector no encontró al perro, **Interpretar vídeo con IA** permite revisar fotogramas sin recuadro cuando confirmas que aparece un solo perro. El sistema puede seguir sin distinguirlo y debe señalar esa limitación.

El servidor escucha solo en la interfaz local de forma predeterminada. Usa `PORT` para cambiar el puerto y `DOGSENSE_MODEL` para elegir un modelo compatible con imágenes y salidas estructuradas. El modelo predeterminado es `gpt-5-mini`. Las peticiones al proveedor pueden generar costes. El servidor no guarda los fotogramas en disco. La solicitud usa `store: false`, que limita el almacenamiento de respuestas y no garantiza retención cero por parte del proveedor.

## Acceso desde el móvil o GitHub Pages

GitHub Pages sirve archivos estáticos. Para interpretar con IA desde el móvil, aloja el servidor en un entorno con HTTPS y configura un proxy inverso. Define `DOGSENSE_PUBLIC_ORIGIN` con el origen HTTPS del servidor, `DOGSENSE_ACCESS_TOKEN` con un código aleatorio de al menos 24 caracteres y `DOGSENSE_ALLOWED_ORIGINS` con los orígenes HTTPS de la aplicación separados por comas. Un origen de GitHub Pages tiene la forma `https://usuario.github.io`, sin la ruta del repositorio. Si necesitas escuchar fuera de la interfaz local, configura `HOST` y aplica controles de acceso de red.

En la aplicación introduce la dirección HTTPS del servidor y el código de acceso. La dirección se conserva en el navegador después de comprobarla. El código y el consentimiento se mantienen en memoria. Cada vídeo requiere activar el envío. El servidor remite al proveedor fotogramas completos reducidos y notas cercanas. Revisa si aparecen personas y obtén los permisos necesarios.

## Rendimiento y límites

La detección de objetos independiente y el análisis acústico están desactivados de forma predeterminada. Activar la interpretación contextual omite el detector independiente de objetos. La primera descarga de modelos locales puede seguir siendo lenta. El muestreo se limita a 120 imágenes para acotar el trabajo. En vídeos largos se pueden perder movimientos breves. Los modelos locales conservados en memoria se reutilizan mientras se permanece en la pantalla de observación.

El servidor limita el tamaño de las solicitudes, los formatos admitidos, la concurrencia y la frecuencia. La interpretación remota tiene un tiempo máximo de espera. Si falla, la aplicación muestra la lectura local y señala la limitación. Una corrección posterior o un cambio de trayectoria puede invalidar la lectura contextual.

## Referencias técnicas

- [Entrada de imágenes](https://developers.openai.com/api/docs/guides/images-vision)
- [Salidas estructuradas](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Controles de datos](https://platform.openai.com/docs/guides/your-data)


## Preguntas sobre un vídeo

El panel **Pregúntale a DogSense sobre este vídeo** aparece en el informe. Escribe una pregunta en español, por ejemplo, qué cambia cuando pasa un patinete. DogSense prepara hasta tres secuencias de fotogramas. Si ya hay conversaciones de ese perro, puede enviar los últimos cuatro intercambios para entender preguntas de seguimiento.

Cuando recibe una respuesta, la guarda junto con el vídeo en el diario local. Al volver a abrir el informe, se conserva la conversación y puedes saltar al fotograma usado como evidencia. La copia del vídeo sigue almacenada en el dispositivo y no se remite al servicio para contestar. Los intercambios no entrenan automáticamente el modelo.

Cada pregunta requiere consentimiento para enviar sus datos. La respuesta depende de los fotogramas seleccionados y puede pasar por alto momentos no incluidos. Sin un servicio con clave configurado, la sección se muestra, pero no puede contestar.

