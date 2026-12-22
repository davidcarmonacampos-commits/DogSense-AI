// Everyday opportunities only. No routine asks the owner to elicit distress.
export const GROUPS=[
  ['home','Casa y descanso'],['walks','Paseos y entorno'],['social','Relaciones'],
  ['play','Juego y aprendizaje'],['care','Cuidados y autonomía']
];
const sets={
  rest:[['settle','Se tumbó o descansó','activity'],['move','Cambió de sitio','activity'],['distress','Parecía incómodo','avoidance']],
  explore:[['sniff','Olfateó o exploró','exploration'],['approach','Se acercó por iniciativa propia','avoidance'],['avoid','Se apartó','avoidance'],['pause','Hizo una pausa','activity']],
  response:[['orient','Se orientó hacia lo ocurrido','response'],['bark','Ladró','response'],['pull','Tiró de la correa','response'],['jump','Saltó o dio un brinco','response'],['avoid','Se alejó','avoidance'],['settle','Retomó su actividad','return'],['distress','Parecía incómodo','response']],
  leash:[['pull','Tiró de la correa','response'],['pause','Hizo una pausa','activity'],['orient','Se orientó hacia algo','response'],['settle','Aflojó la correa o retomó el paso','return'],['avoid','Se alejó','avoidance']],
  social:[['approach','Buscó contacto','social'],['orient','Se orientó hacia alguien','social'],['avoid','Se apartó','avoidance'],['pause','Hizo una pausa','social'],['risk','Hubo riesgo de mordida','safety']],
  play:[['play','Inició o mantuvo el juego','play'],['pause','Hizo pausas','play'],['avoid','Se apartó','avoidance'],['settle','Volvió a descansar','return'],['risk','Hubo riesgo de mordida','safety']],
  cue:[['respond','Respondió a una señal conocida','training'],['delayed','Respondió tras una pausa','training'],['distract','Se orientó hacia otra cosa','training'],['avoid','Dejó de participar','avoidance']],
  care:[['approach','Se acercó voluntariamente','handling'],['avoid','Se apartó del contacto','handling'],['pause','Pidió o hizo una pausa','handling'],['distress','Parecía incómodo','handling'],['risk','Hubo riesgo de mordida','safety']],
  alone:[['settle','Descansó','separation'],['door','Permaneció cerca de la puerta','separation'],['vocal','Ladró o gimió','separation'],['move','Se desplazó repetidamente','separation'],['distress','Parecía angustiado','separation']],
  meal:[['eat','Comió con normalidad','activity'],['pause','Se detuvo','activity'],['avoid','Se apartó','avoidance'],['distress','Parecía incómodo','avoidance'],['risk','Hubo riesgo de mordida','safety']]
};
// id, title, group, dimensions, sign set, duration, prompt, question, care, safety flags
const entries=[
 ['sleep','Sueño y descanso prolongado','home',['activity','return'],'rest','1–3 minutos','Guarda un fragmento mientras duerme o descansa por iniciativa propia.','¿Qué ocurría antes y después del descanso?','No lo despiertes ni acerques la cámara a su cara.'],
 ['wake','Al despertar por sí solo','home',['activity','return'],'rest','30–60 segundos','Si se despierta de forma natural, graba cómo se incorpora y continúa su rutina.','¿Se levantó enseguida o permaneció descansando?','Espera a que despierte por sí mismo.'],
 ['settlePlace','Elección de lugar para descansar','home',['activity','exploration'],'rest','1–2 minutos','Graba cómo elige un lugar entre los que usa normalmente.','¿Qué lugares tenía disponibles y cuál eligió?','No lo muevas ni bloquees sus lugares habituales.'],
 ['household','Actividad cotidiana en casa','home',['response','return'],'response','30–90 segundos','Registra una actividad normal de casa mientras el perro está presente.','¿Qué hacía antes y pudo continuar después?','Mantén la rutina habitual y dale espacio.'],
 ['doorbell','Timbre o golpes habituales','home',['response','return'],'response','30–90 segundos','Si suena el timbre de forma natural, guarda lo anterior y lo posterior si está grabando.','¿Cuándo se orientó y cuándo retomó su actividad?','No hagas sonar el timbre para provocar una respuesta.',['trigger']],
 ['streetNoise','Ruidos de la calle desde casa','home',['response','return'],'response','30–90 segundos','Si aparece un ruido cotidiano, guarda un fragmento de la cámara habitual.','¿Qué ruido fue y qué hizo después?','Evita exponerlo a ruidos fuertes o repetirlos.',['trigger']],
 ['homeMovement','Personas que se mueven por casa','home',['social','response'],'social','30–60 segundos','Graba una escena normal en la que alguien pasa cerca sin buscar contacto.','¿Se orientó, siguió descansando o se apartó?','Deja que el perro elija dónde estar.',['social']],
 ['homeArrival','Llegada habitual a casa','home',['social','return'],'social','1–2 minutos','Guarda una llegada normal y el tiempo posterior hasta que retome su rutina.','¿Quién inició el saludo y cómo terminó?','Evita estimularlo para conseguir un saludo intenso.',['social']],
 ['homeDeparture','Antes de una salida habitual','home',['separation','response'],'alone','30–90 segundos','Si ya existe una grabación, guarda el tramo anterior a una salida habitual.','¿Qué hacía al ver las señales habituales de salida?','No simules salidas repetidas ni prolongues ausencias.',['alone']],
 ['aloneStart','Primeros minutos a solas','home',['separation','response'],'alone','2–5 minutos de una grabación existente','Revisa una ausencia habitual con cámara fija si ya está disponible.','¿Cuánto tiempo llevaba solo y qué ocurrió primero?','Si hay angustia, evita repetir la ausencia para grabar y consulta con un profesional.',['alone']],
 ['aloneLater','Descanso durante una ausencia','home',['separation','return'],'alone','1–3 minutos de una grabación existente','Si ya tienes una grabación de una ausencia normal, guarda un tramo posterior.','¿Pudo descansar o siguió pendiente de la puerta?','Nunca alargues la ausencia para completar esta observación.',['alone']],
 ['quietWalk','Paseo en una zona tranquila','walks',['activity','exploration'],'explore','1–2 minutos','Graba un tramo tranquilo de un paseo habitual con el entorno visible.','¿Con qué frecuencia se detuvo a explorar?','Sujeta la correa y prioriza la seguridad vial.'],
 ['busyWalk','Paseo con actividad alrededor','walks',['response','activity'],'response','1–2 minutos','Guarda un tramo de un paseo normal en un lugar que ya frecuente.','¿Qué había alrededor cuando cambió su ritmo?','Aléjate si muestra incomodidad. No busques multitudes.',['trigger']],
 ['wheels','Bicicletas y patinetes al pasar','walks',['response','return'],'response','30–90 segundos','Si un vehículo con ruedas pasa de forma natural, guarda el antes, el paso y el después.','¿A qué distancia pasó y qué hizo el perro después?','Mantén distancia segura. No pidas que pasen cerca del perro.',['trigger']],
 ['dogsWalk','Otros perros a distancia','walks',['social','response','avoidance'],'response','30–90 segundos','Si aparece otro perro durante el paseo normal, guarda un fragmento desde una distancia cómoda.','¿Se acercó, se apartó o continuó al aumentar la distancia?','No organices encuentros para obtener una reacción.',['trigger','social']],
 ['peopleWalk','Personas que pasan','walks',['social','response'],'response','30–90 segundos','Guarda un paso espontáneo de personas durante un paseo seguro.','¿Se orientó hacia ellas o siguió su camino?','Evita aproximaciones forzadas y respeta a los demás.',['trigger','social']],
 ['traffic','Tráfico y cruces habituales','walks',['response','activity'],'response','30–60 segundos','Graba desde un lugar seguro un tramo normal cerca de una calle que ya recorréis.','¿Qué cambió al esperar o continuar?','No grabes mientras cruzas ni acerques al perro al tráfico.',['trigger']],
 ['animals','Aves u otros animales a distancia','walks',['exploration','response'],'response','30–90 segundos','Si aparecen animales de forma natural, guarda la escena a distancia.','¿Se orientó, siguió caminando o se apartó?','Evita persecuciones y mantén control seguro.',['trigger']],
 ['sniffWalk','Exploración con la nariz','walks',['exploration','activity'],'explore','1–2 minutos','Graba una pausa de olfateo elegida por el perro en su ruta habitual.','¿Cuánto exploró y cómo retomó el paseo?','Permite explorar si el lugar es seguro.'],
 ['routeChoice','Elección de ruta habitual','walks',['exploration','avoidance'],'explore','30–90 segundos','Si hay una elección segura en el paseo, graba qué dirección toma espontáneamente.','¿Qué opciones tenía y qué eligió?','No permitas acceso a vías o lugares peligrosos.'],
 ['leash','Correa durante el paseo','walks',['response','activity'],'leash','1–2 minutos','Graba un tramo normal donde se vean el perro, la correa y parte del camino.','¿Cuándo observaste tensión en la correa y cuándo se aflojó?','No tires de la correa para provocar una respuesta.'],
 ['walkReturn','Vuelta a casa tras el paseo','walks',['return','activity'],'rest','1–3 minutos','Guarda el momento en que vuelve del paseo y se instala por sí mismo.','¿Qué hizo antes de descansar o continuar activo?','No prolongues el paseo para cansarlo.'],
 ['familiar','Saludo a una persona conocida','social',['social','return'],'social','30–90 segundos','Graba un saludo espontáneo con alguien conocido que acepte participar.','¿Quién se acercó primero y hubo pausas?','Deja que el perro se retire sin seguirlo.',['social']],
 ['visitor','Visitas habituales en casa','social',['social','response'],'social','1–2 minutos','Si ya hay una visita normal, guarda una interacción espontánea a distancia.','¿Cómo cambió su actividad cuando llegó la visita?','No pidas contacto a la visita. Mantén separación segura si hay riesgo.',['social','trigger']],
 ['choiceContact','Contacto solicitado por el perro','social',['social','avoidance'],'social','30–60 segundos','Graba un momento en que el perro busca compañía o contacto por iniciativa propia.','¿Pudo terminar el contacto cuando quiso?','Respeta cualquier retirada.',['social']],
 ['dogPlay','Juego espontáneo con un perro conocido','social',['play','social'],'play','30–90 segundos','Solo si ya juegan de forma segura, guarda un tramo con pausas y reanudaciones.','¿Ambos iniciaron o retomaron el juego?','No juntes perros para la prueba. Separa con seguridad si hay tensión.',['social','play']],
 ['dogDistance','Observar perros sin contacto','social',['social','avoidance'],'response','30–90 segundos','Si ve otro perro desde una distancia cómoda en su paseo, guarda la secuencia.','¿Qué hizo al ganar distancia?','Evita acercamientos. Si hay riesgo, revisa solo vídeos existentes.',['social','trigger']],
 ['toy','Juego con un juguete habitual','play',['play','activity'],'play','30–60 segundos','Ofrece su juguete habitual si le apetece jugar y graba el inicio y las pausas.','¿Quién inició y quién decidió parar?','Detén el juego si se retira.',['play']],
 ['tug','Juego de tirar de un juguete','play',['play','return'],'play','20–60 segundos','Si ya disfruta de este juego, guarda un fragmento de una sesión habitual.','¿Hizo pausas o soltó voluntariamente?','No fuerces la boca ni retires objetos por la fuerza.',['play']],
 ['search','Buscar un objeto conocido','play',['exploration','training'],'explore','30–90 segundos','Si suele buscar un juguete u objeto seguro, graba una búsqueda voluntaria.','¿Dónde buscó y cuándo abandonó o encontró el objeto?','Usa objetos seguros y deja que termine cuando quiera.'],
 ['recall','Llamada ya aprendida','play',['training','social'],'cue','20–60 segundos','Durante una práctica habitual en lugar seguro, graba una señal de llamada conocida.','¿Respondió a la primera señal y qué había alrededor?','Usa refuerzo positivo y una zona cerrada o correa larga segura.'],
 ['knownCue','Otra señal ya aprendida','play',['training','return'],'cue','20–60 segundos','Guarda una señal sencilla que ya conozca durante una sesión normal.','¿Respondió con o sin ayuda?','Haz pocas repeticiones voluntarias y termina si pierde interés.'],
 ['learningBreak','Pausas durante el aprendizaje','play',['training','return'],'cue','30–90 segundos','Graba una pausa espontánea en una sesión breve de señales conocidas.','¿Volvió a participar por iniciativa propia?','No alargues la sesión para conseguir respuestas.'],
 ['afterPlay','Después del juego','play',['return','activity'],'rest','1–3 minutos','Guarda cómo vuelve a su rutina después de un juego normal.','¿Qué hizo tras terminar y cuánto tardó en descansar?','No intensifiques el juego para medir su recuperación.'],
 ['water','Beber agua','care',['activity','handling'],'meal','20–60 segundos','Si bebe de forma habitual, graba desde cierta distancia sin interrumpir.','¿Qué hizo antes y después de beber?','Mantén siempre agua disponible.'],
 ['harness','Poner el arnés habitualmente','care',['handling','avoidance'],'care','20–60 segundos','Si acepta el arnés con normalidad, graba la preparación de un paseo.','¿Se acercó o se apartó durante la colocación?','No lo sujetes para completar la grabación.'],
 ['brush','Cepillado voluntario','care',['handling','avoidance'],'care','20–60 segundos','Guarda una parte de un cepillado habitual que acepte.','¿Pudo alejarse o pedir una pausa?','Para si se aparta. Consulta si sospechas dolor.'],
 ['paws','Revisión habitual de patas','care',['handling','avoidance'],'care','20–40 segundos','Solo si acepta este cuidado habitual, guarda una breve revisión de las patas.','¿Hubo retirada o pausas?','No manipules una pata dolorida ni fuerces el contacto.'],
 ['car','Viaje habitual en coche','care',['response','return'],'response','30–90 segundos','Si ya viaja de forma segura, otra persona puede grabar un tramo normal.','¿Qué ocurrió al subir o al terminar el viaje?','El conductor no debe grabar. Usa un sistema de retención adecuado.',['trigger']],
 ['mobility','Levantarse y caminar en casa','care',['activity','handling'],'rest','30–60 segundos','Guarda un momento natural en que se levanta y camina por casa.','¿Hubo cambios respecto a su movilidad habitual?','No le pidas saltar ni subir escaleras. Ante cambios bruscos consulta al veterinario.']
];
export const EXTRA_SCENARIOS=entries.map(([id,title,group,dimensions,signSet,duration,prompt,question,care,flags=[]])=>({
  id,title,group,dimensions,signSet,duration,prompt,question,care,flags,
  context:group==='walks'?'Paseo':group==='play'?'Juego':'En casa',priority:group==='walks'?3:4,days:2
}));
export function extraOptions(s){
  return (sets[s?.signSet]||[]).map(([key,label])=>[key,label]);
}
export function extraCriterion(s,key){
  return (sets[s?.signSet]||[]).find(([k])=>k===key)?.[2]||null;
}
export const LEGACY_META={
  rest:['home',['activity','return'],[]],walk:['walks',['activity','exploration','response'],[]],
  social:['social',['social','avoidance'],['social']],play:['play',['play','return'],['play']],
  recovery:['home',['return','activity'],[]],alone:['home',['separation'],['alone']],
  encounter:['walks',['response','social','avoidance'],['trigger','social']],
  sound:['home',['response','return'],['trigger']],meal:['care',['activity','avoidance'],[]],
  training:['play',['training'],[]],handling:['care',['handling','avoidance'],[]]
};
export function routineMeta(s){
  if(s&&!s.group&&!LEGACY_META[s.id])s=EXTRA_SCENARIOS.find(x=>x.id===s.id)||s;
  const [group,dimensions,flags]=LEGACY_META[s?.id]||[];
  return {group:s?.group||group||'home',dimensions:s?.dimensions||dimensions||[],flags:s?.flags||flags||[]};
}
