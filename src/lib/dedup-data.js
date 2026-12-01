// Synthetic data for the duplicates lab. Every name, email and phone is fictional (example.com is reserved).
//
// `text` is the CV exactly as CvTextExtractor returns it in the Backoffice upload (motor, SED-1549 branch):
//   - pdf  → PDFTextStripper + PdfTextExtractor.normalize(): no tabs, no blank lines, single spaces, trimmed.
//            npm run check asserts every pdf text is unchanged by that normalize().
//   - docx → XWPFWordExtractor.getText() with no normalization: one "\n" per paragraph (empty paragraphs
//            leave blank lines), table cells joined by "\t", spacing kept as typed.
// How PDFTextStripper orders text in multi-column layouts can't be reproduced here; the texts use the
// single-column reading order it produces for simple layouts.
//
// Expected answers per case:
//   rule   → what SED-1565's rule should say: same email AND same normalized full name → that talentId, else null.
//   person → whether the CV really belongs to someone already registered (what a recruiter would say).

export const DEDUP_BASE = [
  { talentId: 1001, firstName: 'Eudora', lastName: 'Téllez Armenta', email: 'eudora.tellez@example.com' },
  { talentId: 1002, firstName: 'José Luis', lastName: 'Pérez García', email: 'jl.perez@example.com' },
  { talentId: 1003, firstName: 'María Fernanda', lastName: 'Ruiz Ochoa', email: 'mafer.ruiz@example.com' },
  { talentId: 1004, firstName: 'Carlos', lastName: 'Méndez Soto', email: 'carlos.mendez@example.com' },
  { talentId: 1005, firstName: 'Ana Sofía', lastName: 'Lara Vega', email: 'contacto@laravega.example.com' },
  { talentId: 1006, firstName: 'Ricardo', lastName: 'Lara Vega', email: 'contacto@laravega.example.com' },
  { talentId: 1007, firstName: 'Candidato', lastName: 'Desconocido', email: 'd.ibarra@example.com' },
  { talentId: 1008, firstName: 'Iván', lastName: 'Ortega Ríos', email: 'IVAN.ORTEGA@Example.com' },
  { talentId: 1009, firstName: 'Paola', lastName: 'Gutiérrez Nava', email: 'paola.gn@example.com' },
  { talentId: 1010, firstName: 'Rodrigo', lastName: 'Salas Peña', email: 'rodrigo.salas@example.com' },
];

export const DEDUP_CASES = [
  {
    id: 'cv-01',
    title: 'Mismos datos',
    trap: 'Nombre y correo idénticos a los registrados en la base.',
    format: 'docx',
    expected: { rule: 1001, person: 1001 },
    text: `SCRUM MASTER
Eudora Téllez Armenta
Querétaro, México   ·   eudora.tellez@example.com
Tengo más de cinco años como Scrum Master en equipos de software. Mi experiencia en pruebas me ayuda a detectar dónde se atasca una entrega. Trabajo con el equipo para acordar un cambio pequeño y revisar en la siguiente retrospectiva si funcionó.
Experiencia profesional
Scrum Master  ·  Bruma Sistemas
Marzo de 2023 – actualidad  |  Plataforma de logística
Acompaño a dos equipos que desarrollan el portal de embarques y la API de rastreo. Durante la planificación, los ayudo a identificar dependencias y acordar un objetivo de sprint que puedan verificar en la revisión.
Al revisar el tablero de Jira, detectamos que las historias se acumulaban antes de pruebas. Facilité un acuerdo entre desarrollo y QA para probar entregas más pequeñas. En tres meses, la mediana de espera bajó de cuatro a dos días.
Invité a personal de almacén a las revisiones de sprint. Sus ejemplos de embarques parciales ayudaron al Product Owner a priorizar una corrección en el rastreo.
Scrum Master  ·  Taller Digital Sabino
Julio de 2021 – febrero de 2023  |  Comercio electrónico
Facilité retrospectivas para un equipo de siete personas. Cuando las incidencias de soporte empezaron a desplazar el trabajo previsto, acordamos una guardia rotativa y revisamos su impacto durante tres sprints.
Trabajé con la Product Owner y el equipo para dividir la función de devoluciones en entregas pequeñas. La primera versión permitió al personal de tienda registrar la solicitud mientras se desarrollaba el reembolso automático.
Formación y certificación
Ingeniería en Sistemas Computacionales  ·  Instituto Tecnológico de Querétaro
Professional Scrum Master I (PSM I)  ·  Scrum.org, 2021
Herramientas e idiomas
Jira para seguimiento de bloqueos y tiempos de ciclo, Confluence para acuerdos de equipo y Miro para talleres de refinamiento y retrospectivas.
Español nativo  ·  Inglés B2 para facilitar reuniones y documentar acuerdos.
`,
  },
  {
    id: 'cv-02',
    title: 'Nombre en mayúsculas y sin acentos',
    trap: 'El CV indica "IVAN ORTEGA RIOS"; la base registra "Iván Ortega Ríos" y el correo en mayúsculas.',
    format: 'pdf',
    expected: { rule: 1008, person: 1008 },
    text: `IVAN ORTEGA RIOS
Desarrollador Full Stack
Guadalajara, Jalisco | ivan.ortega@example.com | 33 1456 7820
PERFIL
Desarrollador con seis años construyendo aplicaciones web con React y Node.js. Me interesa mantener el código simple y medir el impacto de cada cambio en producción.
EXPERIENCIA
Desarrollador Full Stack Sr. – Nube Mercantil
Enero 2022 – Actualidad
Migré el panel de pedidos de jQuery a React y reduje el tiempo de carga inicial de 6 a 2 segundos.
Diseñé la API de facturación en Node.js con PostgreSQL y pruebas de contrato.
Desarrollador Web – Agencia Puerto Azul
Junio 2019 – Diciembre 2021
Desarrollé sitios de comercio electrónico con Next.js y pasarelas de pago.
EDUCACIÓN
Ingeniería en Computación – Universidad de Guadalajara, 2019
HABILIDADES
React, Node.js, TypeScript, PostgreSQL, Docker, AWS
IDIOMAS
Español nativo. Inglés avanzado (C1).`,
  },
  {
    id: 'cv-03',
    title: 'Nombre en dos líneas',
    trap: 'El encabezado del PDF separa el nombre y los apellidos en dos líneas.',
    format: 'pdf',
    expected: { rule: 1003, person: 1003 },
    text: `María Fernanda
Ruiz Ochoa
Analista de Datos
Correo: mafer.ruiz@example.com
Teléfono: 55 3321 0987
Ciudad de México
Resumen
Analista de datos con cuatro años de experiencia en reportes comerciales y modelos de pronóstico de demanda. Traduzco preguntas del negocio en tableros que se usan cada semana.
Experiencia
Analista de Datos, Grupo Ferretero del Valle (2022 – a la fecha)
Construí el tablero de ventas por sucursal en Power BI que usa la dirección comercial.
Automaticé con Python la conciliación de inventarios, que antes tomaba dos días al mes.
Analista Jr., Consultora Brújula (2020 – 2022)
Limpieza de bases de clientes y segmentación con SQL.
Educación
Licenciatura en Actuaría, UNAM (2020)
Diplomado en Ciencia de Datos, ITAM (2021)
Herramientas
SQL Server, Python (pandas), Power BI, Excel avanzado
Idiomas
Inglés intermedio (B1)`,
  },
  {
    id: 'cv-04',
    title: 'Apellidos primero',
    trap: 'Tabla de Word con el nombre en orden invertido: "Pérez García, José Luis".',
    format: 'docx',
    expected: { rule: 1002, person: 1002 },
    text: `CURRÍCULUM VITAE

Nombre:\tPérez García, José Luis
Correo electrónico:\tjl.perez@example.com
Teléfono:\t81 2233 4455
Residencia:\tMonterrey, Nuevo León

OBJETIVO
Coordinar proyectos de infraestructura de TI en empresas de manufactura.

EXPERIENCIA LABORAL
Empresa\tPuesto\tPeriodo
Aceros Cumbre\tCoordinador de Infraestructura\t2020 – actual
Grupo Textil Norte\tAdministrador de Redes\t2016 – 2020

Responsable de 14 sitios con enlaces MPLS y la migración del correo a Microsoft 365.
Implementé el respaldo diario de servidores críticos con Veeam y pruebas de restauración trimestrales.

ESTUDIOS
Ingeniería en Electrónica y Comunicaciones — UANL, 2015
Certificación CCNA — Cisco, 2017
ITIL 4 Foundation — 2021

IDIOMAS
Inglés técnico (B2)
`,
  },
  {
    id: 'cv-05',
    title: 'Nombre incompleto',
    trap: 'El CV indica "José Pérez" con el correo de José Luis Pérez García: misma persona, nombre distinto.',
    format: 'pdf',
    expected: { rule: null, person: 1002 },
    text: `José Pérez
Coordinador de Infraestructura TI
jl.perez@example.com · 81 2233 4455 · Monterrey, N.L.
Acerca de mí
Ingeniero con nueve años en redes e infraestructura para manufactura. Me enfoco en continuidad operativa y en documentar para que el equipo no dependa de una sola persona.
Experiencia
Aceros Cumbre — Coordinador de Infraestructura (2020 – actual)
Lidero a cuatro administradores en 14 sitios. Migramos el correo a Microsoft 365 sin interrupciones en planta.
Grupo Textil Norte — Administrador de Redes (2016 – 2020)
Rediseño de la red de planta con VLAN por área y monitoreo con Zabbix.
Formación
Ing. en Electrónica y Comunicaciones, UANL
CCNA (2017), ITIL 4 Foundation (2021)
Idiomas
Inglés B2`,
  },
  {
    id: 'cv-06',
    title: 'Correo compartido, candidato registrado',
    trap: 'Dos registros comparten el correo de un despacho familiar; el CV corresponde a uno de ellos.',
    format: 'pdf',
    expected: { rule: 1006, person: 1006 },
    text: `Ricardo Lara Vega
Contador Público
contacto@laravega.example.com | 222 145 6677 | Puebla, Puebla
Perfil profesional
Contador con ocho años de experiencia en contabilidad general, cierres mensuales y cumplimiento fiscal para pymes.
Experiencia
Despacho Lara Vega Consultores — Contador Senior (2019 – actual)
Llevo la contabilidad de 25 clientes y presento declaraciones mensuales y anuales.
Implementé la conciliación bancaria en CONTPAQi, que redujo el cierre de 8 a 5 días.
Distribuidora Angelópolis — Auxiliar Contable (2016 – 2019)
Registro de pólizas, cuentas por pagar y facturación electrónica.
Educación
Licenciatura en Contaduría Pública — BUAP (2016)
Certificaciones
Diplomado en Impuestos — Colegio de Contadores de Puebla (2020)
Software
CONTPAQi, Excel avanzado, SAT portal`,
  },
  {
    id: 'cv-07',
    title: 'Correo compartido, candidato nuevo',
    trap: 'Mismo correo del despacho, pero el CV corresponde a una persona no registrada: según la regla, es un candidato nuevo.',
    format: 'pdf',
    expected: { rule: null, person: null },
    text: `Daniel Lara Vega
Abogado Corporativo
contacto@laravega.example.com | 222 145 9012 | Puebla, Puebla
Resumen
Abogado con cinco años en derecho corporativo y contratos mercantiles para pymes del sector manufacturero.
Experiencia
Despacho Lara Vega Consultores — Abogado Asociado (2021 – actual)
Redacto y reviso contratos de suministro, arrendamiento y confidencialidad.
Acompaño a clientes en la constitución de sociedades y asambleas.
Notaría Pública 12 de Puebla — Pasante (2019 – 2021)
Preparación de expedientes y cotejo de documentos.
Formación
Licenciatura en Derecho — UPAEP (2019)
Especialidad en Derecho Mercantil — UPAEP (2022)
Idiomas
Inglés intermedio`,
  },
  {
    id: 'cv-08',
    title: 'Correo de una referencia',
    trap: 'Candidato nuevo que incluye como referencia a una persona registrada, con su nombre y correo.',
    format: 'pdf',
    expected: { rule: null, person: null },
    text: `Héctor Salinas Mora
Ejecutivo de Ventas B2B
h.salinas@example.com · 81 4455 6612 · San Nicolás de los Garza, N.L.
Perfil
Ejecutivo comercial con siete años vendiendo soluciones de software a empresas medianas. Cumplí mi cuota anual cinco de los últimos seis años.
Experiencia
Softlogic del Norte — Ejecutivo de Cuentas Clave (2021 – actual)
Administro 40 cuentas y abrí 12 clientes nuevos en el sector salud.
Telecom Regional — Ejecutivo de Ventas (2017 – 2021)
Venta de enlaces dedicados y telefonía IP a pymes.
Educación
Licenciatura en Mercadotecnia — Universidad Regiomontana (2017)
Referencias laborales
Paola Gutiérrez Nava — Gerente Comercial, Softlogic del Norte — paola.gn@example.com
Arturo Benítez — Director, Telecom Regional — 81 3300 1122`,
  },
  {
    id: 'cv-09',
    title: 'Registro sin nombre en la base',
    trap: 'Una carga anterior no identificó el nombre y el registro quedó como "Candidato Desconocido" con este correo.',
    format: 'pdf',
    expected: { rule: null, person: 1007 },
    text: `Diego Ibarra Luna
Técnico en Mantenimiento Industrial
d.ibarra@example.com
442 318 7766
Querétaro, Qro.
Experiencia
Técnico de Mantenimiento — Autopartes del Bajío (2018 – actual)
Mantenimiento preventivo y correctivo a prensas hidráulicas y líneas de ensamble.
Reduje en 30% los paros no programados con un plan de lubricación semanal.
Ayudante de Mantenimiento — Plásticos Corregidora (2015 – 2018)
Apoyo en reparaciones eléctricas y neumáticas.
Formación
Técnico en Mantenimiento Industrial — CONALEP Querétaro (2015)
Curso de PLC Siemens S7-1200 — 2019
Habilidades
Lectura de diagramas eléctricos, neumática, soldadura básica, PLC`,
  },
  {
    id: 'cv-10',
    title: 'CV sin correo',
    trap: 'El CV de un candidato registrado no incluye correo, solo teléfono: la regla no puede identificarlo.',
    format: 'docx',
    expected: { rule: null, person: 1004 },
    text: `Carlos Méndez Soto
Supervisor de Almacén

Tel. 55 6677 8899    ·    Tlalnepantla, Estado de México

EXPERIENCIA

Supervisor de Almacén — Logística Express Norte
2019 – actual
Superviso a 18 personas en recepción, surtido y embarque. Implementé conteos cíclicos semanales y la exactitud de inventario subió de 92% a 98%.

Montacarguista — Centro de Distribución Arco
2015 – 2019
Carga y descarga de tráileres, acomodo en rack y control de entradas en SAP.

ESTUDIOS
Bachillerato técnico en Logística — CETIS 33

CURSOS
Seguridad en el manejo de montacargas (DC-3)
SAP WM básico
`,
  },
  {
    id: 'cv-11',
    title: 'Candidato nuevo',
    trap: 'Sin coincidencias con la base: flujo normal, se registra como candidato nuevo.',
    format: 'pdf',
    expected: { rule: null, person: null },
    text: `Valeria Cruz Domínguez
Diseñadora UX/UI
valeria.cruz@example.com | 55 9012 3344 | CDMX
Sobre mí
Diseñadora de producto con cinco años en apps financieras. Trabajo con investigación de usuarios y pruebas de usabilidad antes de diseñar en alta fidelidad.
Experiencia
Diseñadora UX Sr. — Billetera Ágil (2022 – actual)
Rediseñé el flujo de alta de cuenta y la conversión subió de 41% a 58%.
Diseñadora UI — Estudio Pixel Norte (2019 – 2022)
Sistemas de diseño en Figma para tres clientes de retail.
Educación
Licenciatura en Diseño Gráfico — Universidad Iberoamericana (2019)
Certificación Google UX Design (2021)
Herramientas
Figma, Maze, Miro, Hotjar
Idiomas
Inglés avanzado (C1)`,
  },
  {
    id: 'cv-12',
    title: 'Correo junto a separador "|"',
    trap: 'El encabezado usa "|" sin espacios; el regex de Java lee "6789|paola.gn@example.com".',
    format: 'pdf',
    expected: { rule: 1009, person: 1009 },
    text: `Paola Gutiérrez Nava
Gerente Comercial
Monterrey, N.L.|81 2345 6789|paola.gn@example.com
Perfil
Gerente comercial con diez años liderando equipos de venta consultiva de software empresarial. Construyo procesos de pronóstico que el equipo usa sin depender de mí.
Experiencia
Softlogic del Norte — Gerente Comercial (2020 – actual)
Lidero a 9 ejecutivos; crecimos 35% en ingresos recurrentes en dos años.
Softlogic del Norte — Ejecutiva de Cuentas (2016 – 2020)
Cuentas del sector salud y educación.
Educación
MBA — EGADE Business School (2019)
Licenciatura en Administración — ITESM (2014)
Idiomas
Inglés avanzado (C1)`,
  },
];
