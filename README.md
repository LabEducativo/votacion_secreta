# ⚜️ VotoSecreto · Scouts de Aragón
**Sistema de Votaciones Secretas y Urna Ciega con Garantía de Un Solo Voto**

Aplicación web diseñada con la identidad visual oficial de **Scouts de Aragón** (Federación ASDE) para asambleas, consejos asociativos, elecciones de cargos y consultas internas.

---

## 🚀 Separación Estricta de Rutas (Votantes vs Mesa Electoral)

Para garantizar la total confidencialidad e impedir que los votantes accedan a la administración o manipulen la votación, las rutas están **completamente separadas**:

| Portal | Archivo / URL | Descripción y Permisos |
|---|---|---|
| **🗳️ Portal de Votante** | [index.html](file:///c:/htdocs/Taller%20vibecoding/votaciones/index.html)<br>`http://localhost/Taller%20vibecoding/votaciones/` | **Público y Exclusivo para Votantes**. Interfaz limpia y móvil: solo permite introducir el token personal o votar directamente vía QR / enlace directo. **No contiene menús, ni configuración, ni escrutinio, ni botones de administración.** |
| **🔐 Mesa Electoral (Admin)** | [admin.html](file:///c:/htdocs/Taller%20vibecoding/votaciones/admin.html)<br>`http://localhost/Taller%20vibecoding/votaciones/admin.html` | **Privado y Protegido con PIN/Contraseña**. Control total para la Mesa Electoral: configuración de parámetros, gestión del censo y tokens, proyector de sala con QR gigante, escrutinio interactivo y descarga de Acta Oficial en PDF. |

* **PIN por defecto de la Mesa Electoral:** `scouts2026` *(configurable desde el propio panel)*.

---

## 🎨 Identidad Visual y Colores de Scouts de Aragón

* **Color Primario Institucional:** Púrpura Scout ASDE (`#622599` / Pantone 527 C).
* **Color de Acento:** Oro / Amarillo Scout (`#f59e0b`).
* **Logotipo Oficial:** Integrado localmente (`logo-scouts-aragon.jpg`) con la Flor de Lis Scout y simbología oficial.

---

## 🛡️ Mecanismo de Voto Secreto y "Un Solo Voto"

1. **Tokens Criptográficos Únicos (`SA-XXXX-YYYY`)**:
   - Cada delegado o votante recibe un token personal (o código QR directo).
   - Al depositar el voto en la urna, el token se marca como **CONSUMIDO** en el padrón electoral de forma atómica e irreversible. Nadie puede votar dos veces.
2. **Urna Ciega Desvinculada (Blind Ballot Box)**:
   - La papeleta se deposita en un almacén independiente donde **NO se almacena ningún token, IP, nombre ni identificador de dispositivo**.
   - Es imposible vincular quién votó qué.
3. **Recibo Criptográfico SHA-256**:
   - El votante recibe un hash de comprobación para contrastar con el libro mayor público de la urna.

---

## ⚙️ Parámetros Configurables por Consulta

1. **Título, Exposición de Motivos y Ámbito** (Grupo Scout, Rama, Asamblea General).
2. **Opciones y Candidaturas Dinámicas** (con colores personalizados y descripciones).
3. **Modalidad de Elección**:
   - Opción única (1 voto).
   - Selección múltiple (con límite máximo de $N$ candidatos).
4. **Voto en Blanco**: Opción de abstención/blanco permitida o deshabilitada.
5. **Visibilidad del Escrutinio**: Urna Ciega (oculto hasta finalizar) o En Vivo.
6. **Reglas de Mayoría**: Mayoría Simple, Absoluta (>50%) o Cualificada (2/3).
7. **Quórum Mínimo**: Porcentaje de participación requerido para dar validez al resultado.
8. **Generación e Importación de Censo**: Exportación a CSV e **impresión de tarjetas físicas recortables con QR individual**.
9. **Acta Oficial de Escrutinio**: Documento formal imprimible con certificación de resultados y firmas de la mesa electoral.
