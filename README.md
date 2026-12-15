# DebtRelay

Simulador gratuito de Yediel Cojuc. Compara intereses, plazo y primera deuda liquidada con un mismo presupuesto mensual. Funciona en inglés canadiense, español de México y francés canadiense. Usa la primera preferencia compatible del navegador y, en su ausencia, `en-CA`. La moneda inicial es CAD.

Captura de escritorio · Android emulado · iPhone emulado · [Ficha EN/ES/FR para el catálogo](catalog.json)

**Ver cómo funciona** abre una guía de cuatro pasos en la moneda seleccionada. Puedes cambiar el pago extra de tres deudas ficticias y comparar la primera liquidación, el plazo y los intereses. Al salir vuelves a tu escenario. En **Ayuda** puedes volver a ver la guía.

Recorrido móvil · Comparación en escritorio · Todas las capturas

## Integración estática

El contenido de `dist/` corresponde a `https://www.ycojuc.dev/herramientas/debtrelay/`. El portafolio gestiona la ruta y la publicación. La aplicación incluye las fuentes, los textos, los iconos y la lista de monedas. No necesita servidor de datos, claves ni cuentas.

`npm run build` genera los archivos estáticos. Para otra ruta, `npm run build -- --base /otra/ruta/` ajusta recursos, manifiestos y service worker. También admite `DEBTRELAY_BASE`. Servir la ruta con barra final en HTTPS. El servidor debe entregar `sw.js` como JavaScript y los archivos `.webmanifest` como `application/manifest+json`. Permitir la revalidación de `sw.js` y publicar juntos el índice, los recursos y el worker de la versión.

## Cálculo y datos

- Cada saldo y pago es un entero `bigint` en unidades menores. Se calcula el interés mensual sobre cada saldo inicial con la tasa nominal anual dividida entre 12 y se redondean las mitades hacia arriba. El mínimo se limita al saldo con intereses. El sobrante se redistribuye de inmediato y el presupuesto mensual se conserva.
- Bola de nieve ordena por saldo pendiente ascendente y luego por tasa descendente. Avalancha invierte las prioridades. Híbrida elige una única deuda por debajo del umbral inicial y sigue con avalancha. El orden de captura resuelve los empates restantes y las liquidaciones simultáneas. Estas proyecciones son orientativas. La [Agencia del Consumidor Financiero de Canadá](https://www.canada.ca/en/financial-consumer-agency/services/debt/paying-debt.html) explica las dos prioridades básicas.
- La fecha inicial corresponde al primer pago. Si el día no existe en un mes, se usa el último día y después se recupera el día original. La fecha final editable es inclusiva. Su valor inicial es el último día representable con el formato de cuatro dígitos `YYYY-MM-DD`. Si no se puede liquidar el saldo durante el periodo, el resultado queda sin fecha de liquidación.
- El [catálogo ISO 4217 de SIX](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html) está versionado en [currencies.json](src/currencies.json). La lista del 17 de septiembre de 2026 contiene 155 códigos con unidad menor numérica tras excluir los fondos. El script [currencies.ps1](scripts/currencies.ps1) actualiza esa copia a partir del XML oficial. La aplicación no consulta cotizaciones. Una conversión requiere tipo, fecha y fuente, se aplica a todos los importes y queda visible en los CSV.
- Por defecto, las cifras permanecen en memoria hasta que cierras o recargas la pestaña. En **Historial** puedes activar **Guardar en este dispositivo**. El navegador guarda las deudas, planes, pagos y recordatorios en una clave de DebtRelay para su ruta. Quien tenga acceso al perfil del navegador puede leerlos. Desactivar el guardado elimina esa copia y conserva la sesión. **Borrar registros** elimina los pagos, recordatorios y la proyección original, y mantiene las deudas y los ajustes actuales.

## Pagos y vencimientos

Al registrar el primer pago se conserva la proyección original. El corte del nuevo plan es la fecha del último pago registrado. Desde el mes inicial se suman intereses una vez al mes antes de restar los pagos registrados. Los pagos del mismo día se aplican en orden de captura. Un saldo posterior confirmado sustituye la estimación. El importe de ese pago ya está incluido en ese saldo.

Los pagos del mes de corte reducen los mínimos pendientes y el presupuesto disponible para ese mes. Se respetan los mínimos de las demás deudas. El mes siguiente se retoma el presupuesto habitual. Las tres estrategias comparan los pagos e intereses pendientes. El CSV del plan recalculado incluye el corte y el historial. El CSV original conserva los valores previos al primer registro.

En cada deuda, **Recordar vencimiento** permite guardar un recordatorio y descargar un archivo `.ics` con título neutro, hora, alarma opcional y enlace limpio a DebtRelay. Importa el archivo al calendario para que este gestione el aviso. Editar o eliminar el recordatorio en DebtRelay deja intactas las copias importadas.

Pagos en móvil · Plan recalculado · Recordatorio · Historial

## Pago extraordinario

**¿A qué deuda mando este extra?** usa la proyección que estás viendo. Elige un monto, una fecha y una estrategia. Cada alternativa aplica el pago una sola vez a una deuda con saldo en esa fecha. El presupuesto mensual, el extra recurrente y los mínimos del plan se mantienen. La simulación no modifica el historial.

Se supone que el acreedor descuenta el extra del saldo después del pago ordinario si coinciden ese día, antes del próximo cálculo mensual de interés. El excedente queda sin asignar. El ahorro en meses compara los meses calendario de los últimos pagos. Si alguno de los dos planes no tiene fecha de liquidación, el ahorro se muestra como «—».

## Respaldo sin conexión

**Respaldo** permite descargar un archivo `.debtrelay` con las deudas, planes, pagos y recordatorios seleccionados. Los pagos necesitan su deuda y el plan actual. Si omites el plan, las deudas conservan su moneda y se abren con los ajustes iniciales. La proyección original solo se puede incluir con todas las deudas. Si guardas pagos sin esa proyección, las deudas y los ajustes seleccionados sirven como referencia.

El formato v1 usa Web Crypto con [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) de 256 bits, encabezado autenticado y un vector aleatorio de 96 bits. Deriva la clave con [PBKDF2-HMAC-SHA-256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2), 600 000 iteraciones y una sal aleatoria de 128 bits por archivo. Necesita HTTPS o localhost. Usa una contraseña larga y única. DebtRelay no puede recuperarla.

Al restaurar, revisa el contenido antes de confirmar el reemplazo. La preferencia de guardado de este dispositivo se mantiene. Si está activa, se sustituye también la copia local. Los recordatorios restaurados no modifican los eventos importados en tu calendario.

## Instalación y actualizaciones

En Android se utiliza el [aviso de instalación del navegador](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event) cuando está disponible. En iPhone se muestran los [pasos de Safari](https://support.apple.com/es-mx/guide/iphone/iphea86e5236/ios). La primera apertura necesita red hasta que el pie indique disponibilidad sin conexión.

La app comprueba nuevas versiones al iniciar, recuperar el foco o la conexión, volver a primer plano y cada 24 horas mientras permanece abierta. El identificador es estable en los tres idiomas. El aviso aparece cuando la nueva versión ya está preparada. Al pulsar **Recargar** se [activa el worker en espera](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/skipWaiting) y se traspasa el escenario activo una sola vez en memoria. Si el navegador termina el worker antes de recuperarlo, la app avisa de la pérdida. El traspaso no crea una copia permanente.

## Validación

Con Node.js 22.21.1 y npm, las dependencias se reproducen con `npm ci`. Las pruebas de navegador requieren los binarios de `npx playwright install chromium webkit`.

`npm run typecheck`, `npm run lint`, `npm test` y `npm run build` cubren tipos, reglas, pruebas unitarias y compilación. Para probar el build, `npm run preview -- --host 127.0.0.1` sirve la ruta local. `npm run test:app`, `npm run test:guide` y `npm run test:pwa` usan `APP_URL` o, por defecto, `http://127.0.0.1:4173/herramientas/debtrelay/`. `npm run test:update` usa un servidor efímero con dos revisiones diferenciadas del mismo build.

`npm run test:records` utiliza la misma variable `APP_URL`. Prueba el registro y la corrección de pagos, los CSV, el archivo de calendario, el guardado opcional y el borrado sin conexión.

`npm run test:transfer` usa `APP_URL` para verificar el pago extraordinario y la restauración de archivos completos y parciales sin red. Incluye cancelación, contraseña incorrecta, archivo dañado y fallo de escritura local. Guarda capturas de datos ficticios en `output/playwright/tmp/transfer/`.

Las capturas y pruebas móviles corresponden a emulación con Chromium y WebKit. Se simulan la señal de instalación de Android y el modo independiente. No se ha verificado la instalación nativa en teléfonos físicos.
