# ⚜️ VotoSecreto · Scouts de Aragón
**Sistema de Votaciones Secretas y Urna Ciega con Garantía de Un Solo Voto**

Aplicación web diseñada con la identidad visual oficial de **Scouts de Aragón** (Federación ASDE) para asambleas, consejos asociativos, elecciones de cargos y consultas internas.

---

## 🚀 Separación Estricta de Rutas (Votantes vs Mesa Electoral)

| Portal | Archivo / URL | Descripción y Permisos |
|---|---|---|
| **🗳️ Portal de Votación (Votantes)** | [index.html](file:///c:/htdocs/Taller%20vibecoding/votaciones/index.html)<br>`http://localhost:3000/` o `http://192.168.1.X:3000/` | **Público y exclusivo para electores.** Interfaz limpia y móvil: solo permite introducir el código de votación personal o acceder mediante enlace/código QR. No contiene menús, ni configuración, ni escrutinio. |
| **🔐 Mesa Electoral (Admin)** | [admin.html](file:///c:/htdocs/Taller%20vibecoding/votaciones/admin.html)<br>`http://localhost:3000/admin.html` | **Privado y protegido por contraseña/PIN.** Control total para la Mesa Electoral: configuración de parámetros, gestión del censo y tokens, proyector de sala con QR gigante, escrutinio interactivo y descarga de Acta Oficial en PDF. |

---

## 🌐 Cómo Votar desde Otros Navegadores y Teléfonos Móviles

La aplicación cuenta con **dos mecanismos automáticos** para que cualquier delegado pueda votar desde su propio dispositivo (iPhone, Android, ordenador diferente o ventana de incógnito):

### Opción 1: Servidor Local Wi-Fi (Recomendado para Asambleas Presenciales)
1. Haz doble clic en el archivo **`iniciar_servidor.bat`** (en la carpeta `votaciones`).
2. Se abrirá una ventana de consola mostrando la dirección IP de tu red local, por ejemplo:
   ```text
   💻 Panel de Mesa Electoral: http://localhost:3000/admin.html
   📱 Acceso para Votantes:   http://192.168.1.45:3000/
   ```
3. Cualquier persona conectada a la misma red Wi-Fi puede abrir esa dirección en su móvil o escanear el código QR para votar. Todos los votos y tokens se sincronizan en tiempo real.

### Opción 2: Conexión P2P en Vivo (WebRTC)
Si no inicias el servidor local, el proyector de sala y los enlaces generados en el panel de administración incluyen un identificador de sala WebRTC (`?hub=...`). Cuando el votante escanea el QR o abre el enlace en su móvil, su navegador se conecta directamente al panel del administrador para validar el token y depositar el voto sin necesidad de servidores.

---

## 🛡️ Mecanismo de Voto Secreto y "Un Solo Voto"

1. **Tokens Criptográficos Únicos (`SA-XXXX-YYYY`)**:
   - Cada delegado recibe un token personal (o código QR directo).
   - Al depositar el voto en la urna, el token pasa a estado **CONSUMIDO** en el padrón electoral de forma irreversible. Nadie puede votar dos veces.
2. **Urna Ciega Desvinculada (Blind Ballot Box)**:
   - La papeleta se deposita en una urna anónima donde **no se guarda ningún token, IP, nombre ni identificador de dispositivo**.
   - Es matemáticamente imposible vincular quién votó qué.
3. **Recibo Criptográfico SHA-256**:
   - El votante recibe un hash de comprobación para contrastar en el libro mayor público de la urna.
