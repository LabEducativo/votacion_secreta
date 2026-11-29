# 🗳️ VotoSecreto · Sistema Web de Votaciones Anónimas y Seguras

Aplicación web profesional para la gestión y realización de **votaciones secretas** con garantía matemática de **un solo voto por persona** y parametrización completa e independiente para cada consulta.

---

## 🚀 Características Principales

### 1. Garantía Estricta de Voto Secreto (Urna Ciega Desvinculada)
* **Arquitectura de dos almacenes disociados**:
  1. **Registro de Tokens (Padrón)**: Almacena los códigos emitidos y registra únicamente cuándo se consumen para evitar que se vote dos veces.
  2. **Urna Ciega (Ballot Box)**: Almacena las papeletas emitidas sin ninguna relación, clave foránea, dirección IP ni identificador de votante. Es estructuralmente imposible asociar qué votó cada persona.
* **Recibo Criptográfico Auditado (SHA-256)**: Cada elector obtiene al votar un hash único que le permite comprobar en el libro mayor de la urna que su papeleta fue contabilizada.

### 2. Control de "Un Solo Voto"
* Cada votante dispone de un **Token alfanumérico único** (ejemplo: `VT-8492-XQ`) o código QR.
* Al depositar la papeleta en la urna, el token pasa a estado **CONSUMIDO** de forma instantánea e irreversible. Si el usuario intenta votar de nuevo, el sistema rechaza el intento.

### 3. Parámetros Configurables para Cada Votación
Para cada votación que se cree, el administrador puede definir:
* **Información general**: Título, exposición de motivos/descripción, categoría o ámbito (Asamblea, Junta, Claustro, Equipo...).
* **Opciones de votación dinámicas**: Añadir, ordenar, cambiar color y editar descripciones de candidaturas.
* **Tipo de votación**:
  * *Opción única* (unipersonal / un solo voto).
  * *Selección múltiple* (elegir hasta un máximo de $N$ candidatos/opciones).
* **Voto en Blanco**: Activar o desactivar la opción de abstención/voto en blanco.
* **Control de Apertura y Cierre**:
  * Apertura y cierre manual con 1 clic por el moderador.
* **Visibilidad del Escrutinio**:
  * *Urna Ciega Estricta*: Los resultados se mantienen ocultos y cifrados hasta que la votación finaliza para evitar sesgos o votos tácticos.
  * *Escrutinio en Tiempo Real*: Los resultados se actualizan en vivo a medida que se vota.
* **Reglas de Mayoría y Quórum**:
  * Porcentaje mínimo de participación (quórum) requerido.
  * Tipo de mayoría necesaria: Mayoría Simple, Mayoría Absoluta (>50%) o Mayoría Cualificada (2/3).

### 4. Votación Multidispositivo Móvil en Tiempo Real
* **Códigos QR de Acceso Rápido**: Los asistentes pueden escanear el QR con su cámara móvil y votar en segundos.
* **Enlaces directos**: Posibilidad de enviar enlaces con el token integrado (`?poll=...&token=...`) para votar con 1 solo clic.
* **Tarjetas de Votación Imprimibles**: Función para imprimir papeletas físicas recortables con QR individual para asambleas presenciales.
* **Conexión P2P (WebRTC con PeerJS)**: Votación en directo entre dispositivos sin necesidad de configurar servidores complejos.
* **Generador Masivo e Importador de Censo**: Genera $N$ tokens al instante o importa una lista de nombres o correos electrónicos.
* **Exportación y Actas Oficiales**:
  * Exportar tokens a formato CSV.
  * Generar y descargar el **Acta Oficial de Escrutinio en PDF** con desglose porcentual, certificación de quórum y espacios de firma de la mesa electoral.

---

## 📂 Estructura de Archivos

```
C:\htdocs\Taller vibecoding\votaciones\
│
├── index.html        # Aplicación web completa y responsiva
├── app.js            # Lógica criptográfica, urna ciega, tokens y P2P
├── styles.css        # Estilos visuales, animaciones de urna y optimización para impresión
└── README.md         # Documentación de uso y arquitectura técnica
```

---

## 💻 Cómo Ejecutar la Aplicación

1. **Directamente en cualquier navegador**:
   Abre el archivo `index.html` en tu navegador favorito (Chrome, Edge, Firefox, Safari).

2. **A través del servidor web local (Apache / XAMPP / IIS)**:
   Si tienes un servidor local corriendo en el puerto 80 u 8080:
   ```text
   http://localhost/Taller%20vibecoding/votaciones/
   ```
   O desde cualquier teléfono móvil conectado a la misma red Wi-Fi:
   ```text
   http://192.168.1.X/Taller%20vibecoding/votaciones/
   ```

---

## 🔒 Garantía de Seguridad y Privacidad

| Propiedad | Mecanismo |
|---|---|
| **Voto Secreto** | La tabla de votos no almacena identificador de token, IP, navegador ni credenciales. Solo almacena la selección y la marca de tiempo de depósito. |
| **Un Solo Voto** | El token se invalida atómicamente antes de confirmar el depósito en la urna. Una vez marcado como `used`, no puede volver a autorizar ninguna papeleta. |
| **Auditabilidad** | Cada voto genera un hash criptográfico `SHA-256(pollId + token + timestamp + salt)` visible en el libro mayor público de la consulta. |
| **Imparcialidad** | Modo de urna ciega que impide ver los porcentajes provisionales hasta que la votación concluye. |
