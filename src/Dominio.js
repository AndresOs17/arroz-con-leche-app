/**
 * Dominio.js — Lógica pura de venta-v1 (contrato v7).
 *
 * JavaScript puro: sin APIs de Google ni de Node, sin import/export,
 * sin campos privados (#), sin new Date() sin argumentos. La hora llega
 * siempre como parámetro `ahoraMs` (milisegundos).
 *
 * Cada operación recibe (estado, datos, ahoraMs) y devuelve
 *   { ok, mensaje, cambios: { insertar, actualizar } } (más campos propios).
 * Excepción: `disponibilidad` devuelve un objeto plano (§6).
 * No muta la entrada. Si ok es falso, no hay cambios.
 *
 * `estado` = { config, productos, lotes, movimientos, pedidos, items, pagos }.
 *   config: objeto plano { clave: valor }.
 *   Fechas en el dominio: milisegundos (number) o '' / null si vacías.
 */
const Dominio = {
  NEGOCIO_ID: 'arroz-2026',
  PRODUCTO_ID: 'MEDIANO',
  DEF_MAX_VASOS: 4,
  DEF_TTL_MIN: 30,
  DEF_VIDA_UTIL_H: 48,
  MAX_VIDA_UTIL_H: 48,
  METODOS: ['EFECTIVO', 'LLAVE'],
  ENTREGA_TIPOS: ['RECOGER', 'APARTAMENTO', 'PUNTO_ENCUENTRO'],

  // ---------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------

  _esVerdadero(v) {
    if (v === true) return true;
    if (typeof v === 'string') return v.trim().toUpperCase() === 'TRUE';
    return false;
  },

  _esVacio(v) {
    return v === '' || v === null || v === undefined;
  },

  // Solo acepta number finito (§2). Texto, booleanos, NaN, Infinity -> null.
  _num(v) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return v;
  },

  _esEnteroFinito(v) {
    return typeof v === 'number' && isFinite(v) && Number.isInteger(v);
  },

  _trim(v) {
    return typeof v === 'string' ? v.trim() : v;
  },

  // Acepta number (ms) o Date -> ms. Vacío -> null. Texto u otro -> undefined (inválido).
  _aMs(v) {
    if (this._esVacio(v)) return null;
    if (typeof v === 'number') return isFinite(v) ? v : undefined;
    if (v instanceof Date) {
      const t = v.getTime();
      return isNaN(t) ? undefined : t;
    }
    return undefined;
  },

  // Antepone ' a texto que empiece por caracteres de fórmula (=, +, -, @, tab, CR).
  _blindarTexto(v) {
    if (typeof v !== 'string' || v.length === 0) return v;
    if (/^[=+\-@\t\r]/.test(v)) return "'" + v;
    return v;
  },

  _normalizarTelefono(v) {
    if (this._esVacio(v)) return null;
    // Solo string o number finito; booleanos y objetos -> null.
    if (typeof v !== 'string' && !(typeof v === 'number' && isFinite(v))) return null;
    let s = String(v).replace(/[\s\-()]/g, '');
    s = s.replace(/^\+57/, '');
    if (s.length === 12 && s.startsWith('57')) s = s.slice(2);
    if (/^3\d{9}$/.test(s)) return s;
    return null;
  },

  _rellenar(n, ancho) {
    let s = String(n);
    while (s.length < ancho) s = '0' + s;
    return s;
  },

  _siguienteId(prefijo, ancho, grupos) {
    const re = new RegExp('^' + prefijo.replace('-', '\\-') + '(\\d+)$');
    let max = 0;
    for (const g of grupos) {
      for (const fila of g.filas) {
        const val = fila[g.campo];
        if (this._esVacio(val)) continue;
        const m = re.exec(String(val).trim());
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > max) max = num;
        }
      }
    }
    return prefijo + this._rellenar(max + 1, ancho);
  },

  _siguientePedidoId(estado) {
    return this._siguienteId('P-', 4, [
      { filas: estado.pedidos, campo: 'pedido_id' },
      { filas: estado.items, campo: 'pedido_id' },
      { filas: estado.pagos, campo: 'pedido_id' },
      { filas: estado.movimientos, campo: 'pedido_id' },
    ]);
  },

  _numSeguido(id) {
    return parseInt(String(id).slice(id.indexOf('-') + 1), 10);
  },

  _siguienteItemNum(estado) {
    return this._numSeguido(this._siguienteId('I-', 4, [{ filas: estado.items, campo: 'item_id' }]));
  },
  _siguientePagoId(estado) {
    return this._siguienteId('PG-', 4, [{ filas: estado.pagos, campo: 'pago_id' }]);
  },
  _siguienteMovNum(estado) {
    return this._numSeguido(this._siguienteId('M-', 4, [{ filas: estado.movimientos, campo: 'mov_id' }]));
  },
  _siguienteMovId(estado) {
    return this._siguienteId('M-', 4, [{ filas: estado.movimientos, campo: 'mov_id' }]);
  },
  _siguienteLoteId(estado) {
    return this._siguienteId('L-', 3, [{ filas: estado.lotes, campo: 'lote_id' }]);
  },

  _rechazo(mensaje, extra) {
    return Object.assign(
      { ok: false, mensaje: mensaje, cambios: { insertar: {}, actualizar: [] } },
      extra || {}
    );
  },

  // ---------------------------------------------------------------------
  // Config / Productos
  // ---------------------------------------------------------------------

  _maxVasos(estado) {
    const v = this._num(estado.config.max_vasos_por_pedido);
    return (v !== null && Number.isInteger(v) && v > 0) ? v : this.DEF_MAX_VASOS;
  },

  _ttlMin(estado) {
    const v = this._num(estado.config.ttl_reserva_min);
    return (v !== null && v > 0) ? v : this.DEF_TTL_MIN;
  },

  _vidaUtilH(estado) {
    const v = this._num(estado.config.vida_util_horas);
    if (v === null || !(v > 0)) return this.DEF_VIDA_UTIL_H;
    return Math.min(v, this.MAX_VIDA_UTIL_H);
  },

  _productoMediano(estado) {
    return estado.productos.find((p) => this._trim(p.producto_id) === this.PRODUCTO_ID) || null;
  },

  // Precio válido: producto MEDIANO existe, activo y precio_cop number finito > 0.
  _precio(estado) {
    const prod = this._productoMediano(estado);
    if (!prod || !this._esVerdadero(prod.activo)) return null;
    const precio = this._num(prod.precio_cop);
    if (precio === null || !(precio > 0)) return null;
    return precio;
  },

  // ---------------------------------------------------------------------
  // Stock
  // ---------------------------------------------------------------------

  _loteVigente(lote, ahoraMs) {
    const vence = this._aMs(lote.vence_en);
    return typeof vence === 'number' && ahoraMs < vence;
  },

  // Normaliza un lote_id/referencia para comparar (recorta si es string).
  _norm(v) {
    return typeof v === 'string' ? v.trim() : v;
  },

  _loteEnvasado(estado, loteId) {
    const id = this._norm(loteId);
    return estado.movimientos.some((m) => this._norm(m.tipo) === 'ENVASADO' && this._norm(m.lote_id) === id);
  },

  // Detiene si hay un movimiento MEDIANO sin lote_id, con lote inexistente o
  // con cantidad no numérica (§4). Devuelve { ok } o { ok:false, mensaje }.
  _validarMovimientosMediano(estado) {
    const idsLotes = new Set();
    for (const l of estado.lotes) {
      const id = this._norm(l.lote_id);
      if (!this._esVacio(id)) idsLotes.add(id);
    }
    for (const m of estado.movimientos) {
      if (this._norm(m.referencia_id) !== this.PRODUCTO_ID) continue;
      if (this._esVacio(this._norm(m.lote_id))) {
        return { ok: false, mensaje: 'Movimiento MEDIANO sin lote_id: operación detenida.' };
      }
      if (!idsLotes.has(this._norm(m.lote_id))) {
        return { ok: false, mensaje: 'Movimiento MEDIANO con lote_id inexistente: operación detenida.' };
      }
      var cant = this._num(m.cantidad);
      if (cant === null) {
        return { ok: false, mensaje: 'Movimiento MEDIANO con cantidad no numérica: operación detenida.' };
      }
      // ENTREGA MEDIANO debe descontar (cantidad < 0). Positiva o cero es
      // stock inconsistente; no se enmascara con Math.abs.
      if (this._norm(m.tipo) === 'ENTREGA' && cant >= 0) {
        return { ok: false, mensaje: 'Movimiento ENTREGA MEDIANO con cantidad no negativa: operación detenida.' };
      }
    }
    return { ok: true };
  },

  _saldosPorLote(estado) {
    const saldos = {};
    for (const l of estado.lotes) saldos[this._norm(l.lote_id)] = 0;
    for (const m of estado.movimientos) {
      if (this._norm(m.referencia_id) !== this.PRODUCTO_ID) continue;
      const id = this._norm(m.lote_id);
      if (this._esVacio(id)) continue;
      saldos[id] = (saldos[id] || 0) + (this._num(m.cantidad) || 0);
    }
    return saldos;
  },

  _saldoVigente(estado, ahoraMs) {
    const saldos = this._saldosPorLote(estado);
    let total = 0;
    for (const l of estado.lotes) {
      if (this._loteVigente(l, ahoraMs)) total += saldos[this._norm(l.lote_id)] || 0;
    }
    return total;
  },

  _vasosDePedido(estado, pedidoId) {
    let n = 0;
    for (const it of estado.items) {
      if (this._norm(it.pedido_id) === this._norm(pedidoId)) n += this._num(it.cantidad) || 0;
    }
    return n;
  },

  _tieneItems(estado, pedidoId) {
    return estado.items.some((it) => this._norm(it.pedido_id) === this._norm(pedidoId));
  },

  _vasosEntregados(estado, pedidoId) {
    // Las filas ENTREGA MEDIANO son negativas (§4). Vasos entregados = -suma de
    // las cantidades negativas. Nunca se usa Math.abs: una cantidad positiva es
    // stock inconsistente que detiene la operación en _validarMovimientosMediano.
    let n = 0;
    for (const m of estado.movimientos) {
      if (this._norm(m.tipo) === 'ENTREGA' && this._norm(m.referencia_id) === 'MEDIANO' && this._norm(m.pedido_id) === this._norm(pedidoId)) {
        const cant = this._num(m.cantidad);
        if (cant !== null && cant < 0) n += -cant;
      }
    }
    return n;
  },

  _pedidoCompleto(p) {
    return !this._esVacio(p.estado_pedido);
  },

  _vasosApartadosDe(estado, p, ahoraMs) {
    if (!this._pedidoCompleto(p)) return 0;
    let aparta = false;
    if (p.estado_pedido === 'CONFIRMADO') aparta = true;
    else if (p.estado_pedido === 'NUEVO') {
      const r = this._aMs(p.reservado_hasta);
      aparta = typeof r === 'number' && ahoraMs < r;
    }
    if (!aparta) return 0;
    const vasos = this._vasosDePedido(estado, p.pedido_id);
    const entregados = this._vasosEntregados(estado, p.pedido_id);
    return Math.max(0, vasos - entregados);
  },

  _apartados(estado, ahoraMs, excluirPedidoId) {
    let n = 0;
    for (const p of estado.pedidos) {
      if (excluirPedidoId && p.pedido_id === excluirPedidoId) continue;
      n += this._vasosApartadosDe(estado, p, ahoraMs);
    }
    return n;
  },

  _disponible(estado, ahoraMs, excluirPedidoId) {
    const saldo = this._saldoVigente(estado, ahoraMs);
    const apart = this._apartados(estado, ahoraMs, excluirPedidoId);
    return Math.max(0, saldo - apart);
  },

  _numLote(loteId) {
    const m = /(\d+)/.exec(String(loteId));
    return m ? parseInt(m[1], 10) : 0;
  },

  _msOInfinito(v) {
    const t = this._aMs(v);
    return typeof t === 'number' ? t : Infinity;
  },

  _cmpFEFO(a, b) {
    const va = this._msOInfinito(a.vence_en), vb = this._msOInfinito(b.vence_en);
    if (va !== vb) return va - vb;
    const ca = this._msOInfinito(a.cocinado_en), cb = this._msOInfinito(b.cocinado_en);
    if (ca !== cb) return ca - cb;
    const na = this._numLote(a.lote_id), nb = this._numLote(b.lote_id);
    if (na !== nb) return na - nb;
    const sa = String(a.lote_id), sb = String(b.lote_id);
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  },

  _lotesFEFO(estado, ahoraMs) {
    const saldos = this._saldosPorLote(estado);
    return estado.lotes
      .filter((l) => this._loteVigente(l, ahoraMs) && (saldos[this._norm(l.lote_id)] || 0) > 0)
      .map((l) => ({ lote: l, saldo: saldos[this._norm(l.lote_id)] }))
      .sort((a, b) => this._cmpFEFO(a.lote, b.lote));
  },

  _repartirFEFO(estado, ahoraMs, cantidad) {
    const lotes = this._lotesFEFO(estado, ahoraMs);
    const total = lotes.reduce((s, x) => s + x.saldo, 0);
    if (total < cantidad) return { ok: false };
    let restante = cantidad;
    const movs = [];
    for (const x of lotes) {
      if (restante <= 0) break;
      const toma = Math.min(x.saldo, restante);
      movs.push({ lote_id: this._norm(x.lote.lote_id), cantidad: -toma });
      restante -= toma;
    }
    return { ok: true, movimientos: movs };
  },

  // MERMA: primero vencidos (con saldo), luego FEFO vigentes.
  _repartirMerma(estado, ahoraMs, cantidad) {
    const saldos = this._saldosPorLote(estado);
    const vencidos = estado.lotes
      .filter((l) => !this._loteVigente(l, ahoraMs) && (saldos[this._norm(l.lote_id)] || 0) > 0)
      .map((l) => ({ lote: l, saldo: saldos[this._norm(l.lote_id)] }))
      .sort((a, b) => this._cmpFEFO(a.lote, b.lote));
    const vigentes = this._lotesFEFO(estado, ahoraMs);
    const orden = vencidos.concat(vigentes);
    const total = orden.reduce((s, x) => s + x.saldo, 0);
    if (total < cantidad) return { ok: false };
    let restante = cantidad;
    const movs = [];
    for (const x of orden) {
      if (restante <= 0) break;
      const toma = Math.min(x.saldo, restante);
      movs.push({ lote_id: this._norm(x.lote.lote_id), cantidad: -toma });
      restante -= toma;
    }
    return { ok: true, movimientos: movs };
  },

  // AJUSTE positivo: lote vigente con fila ENVASADO que vence primero
  // (desempate cocinado_en, lote_id), aunque su saldo sea 0.
  _loteAjustePositivo(estado, ahoraMs) {
    const candidatos = estado.lotes.filter(
      (l) => this._loteVigente(l, ahoraMs) && this._loteEnvasado(estado, l.lote_id)
    );
    if (candidatos.length === 0) return null;
    candidatos.sort((a, b) => this._cmpFEFO(a, b));
    return candidatos[0];
  },

  // ---------------------------------------------------------------------
  // puntos_encuentro
  // ---------------------------------------------------------------------

  _puntosEncuentro(estado) {
    const raw = estado.config.puntos_encuentro;
    if (typeof raw !== 'string') return [];
    const vistos = new Set();
    const out = [];
    for (const parte of raw.split('|')) {
      const t = parte.trim();
      if (t.length === 0 || t.length > 30) continue;
      if (vistos.has(t)) continue;
      vistos.add(t);
      out.push(t);
    }
    return out;
  },

  // ---------------------------------------------------------------------
  // §6 disponibilidad
  // ---------------------------------------------------------------------

  disponibilidad(estado, ahoraMs) {
    const cfg = estado.config || {};
    // Textos ausentes o de solo espacios (tras trim) -> '' (§6).
    const txt = (k) => (typeof cfg[k] === 'string' ? cfg[k].trim() : '');
    const prod = this._productoMediano(estado);
    const activo = prod && this._esVerdadero(prod.activo);

    const base = {
      acepta_pedidos: this._esVerdadero(cfg.acepta_pedidos),
      pasas_activas: this._esVerdadero(cfg.pasas_activas),
      stock_disponible: 0,
      precio_cop: 0,
      max_vasos_por_pedido: this._maxVasos(estado),
      ttl_reserva_min: this._ttlMin(estado),
      proxima_tanda_texto: txt('proxima_tanda_texto'),
      whatsapp_contacto: txt('whatsapp_contacto'),
      llave_pago: txt('llave_pago'),
      titular_llave: txt('titular_llave'),
      msg_aviso_datos: txt('msg_aviso_datos'),
      nombre_venta: txt('nombre_venta'),
      puntos_encuentro: this._puntosEncuentro(estado),
      producto_nombre: '',
      capacidad_oz: null,
    };

    // Producto inexistente o inactivo.
    if (!activo) {
      base.acepta_pedidos = false;
      base.stock_disponible = 0;
      base.precio_cop = 0;
      return base;
    }

    // Producto activo: nombre (trim -> '') y capacidad.
    base.producto_nombre = typeof prod.nombre === 'string' ? prod.nombre.trim() : '';
    const cap = this._num(prod.capacidad_oz);
    base.capacidad_oz = (cap !== null && cap > 0) ? cap : null;

    const precio = this._precio(estado);
    if (precio === null) {
      // Precio inválido con producto activo: conserva nombre y capacidad.
      base.acepta_pedidos = false;
      base.stock_disponible = 0;
      base.precio_cop = 0;
      return base;
    }
    base.precio_cop = precio;

    // Stock inconsistente (§4): acepta_pedidos falso y stock 0; el precio real.
    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) {
      base.acepta_pedidos = false;
      base.stock_disponible = 0;
      return base;
    }
    // Item corrupto en un pedido apartado: igual que el borde de stock inconsistente.
    const chkItems = this._validarItemsApartados(estado, ahoraMs, null);
    if (!chkItems.ok) {
      base.acepta_pedidos = false;
      base.stock_disponible = 0;
      return base;
    }

    base.stock_disponible = this._disponible(estado, ahoraMs, null);
    return base;
  },

  // ---------------------------------------------------------------------
  // Items / resumen
  // ---------------------------------------------------------------------

  _resumen(cantidad, conPasas) {
    const sufijo = conPasas === 0 ? 'sin pasas' : conPasas + ' con pasas';
    return cantidad + ' MEDIANO (' + sufijo + ')';
  },

  _itemsDeVariantes(cantidad, conPasas, precioUnit) {
    const items = [];
    const sinPasas = cantidad - conPasas;
    if (sinPasas > 0) items.push({ cantidad: sinPasas, con_pasas: false, precio_unit_cop: precioUnit });
    if (conPasas > 0) items.push({ cantidad: conPasas, con_pasas: true, precio_unit_cop: precioUnit });
    return items;
  },

  _filaItem(pedidoId, num, v) {
    return {
      item_id: 'I-' + this._rellenar(num, 4),
      pedido_id: pedidoId,
      negocio_id: this.NEGOCIO_ID,
      producto_id: this.PRODUCTO_ID,
      cantidad: v.cantidad,
      con_pasas: v.con_pasas,
      precio_unit_cop: v.precio_unit_cop,
    };
  },

  // Valida los Items de un pedido (sin fallbacks silenciosos).
  // { ok:false, mensaje } si no hay Items o alguno tiene cantidad/precio inválidos.
  // { ok:true, items, vasos, conPasas, total } si todos son válidos.
  _validarItemsPedido(estado, pedidoId) {
    const items = estado.items.filter((it) => this._norm(it.pedido_id) === this._norm(pedidoId));
    if (items.length === 0) return { ok: false, mensaje: 'Pedido sin Items.' };
    let total = 0, vasos = 0, conPasas = 0;
    for (const it of items) {
      const c = this._num(it.cantidad);
      if (c === null || !Number.isInteger(c) || c <= 0) {
        return { ok: false, mensaje: 'Item con cantidad inválida.' };
      }
      const pu = this._num(it.precio_unit_cop);
      if (pu === null || !(pu > 0)) {
        return { ok: false, mensaje: 'Item con precio_unit_cop inválido.' };
      }
      total += c * pu;
      vasos += c;
      if (this._esVerdadero(it.con_pasas)) conPasas += c;
    }
    return { ok: true, items, vasos, conPasas, total };
  },

  // Verifica que todos los pedidos que apartan tengan Items con cantidades válidas.
  // Solo revisa pedidos completos que apartan (CONFIRMADO o NUEVO vigente),
  // saltando excluirPedidoId. No bloquea por vencidos ni incompletos.
  _validarItemsApartados(estado, ahoraMs, excluirPedidoId) {
    for (const p of estado.pedidos) {
      if (excluirPedidoId && this._norm(p.pedido_id) === this._norm(excluirPedidoId)) continue;
      if (!this._pedidoCompleto(p)) continue;
      let aparta = false;
      if (p.estado_pedido === 'CONFIRMADO') aparta = true;
      else if (p.estado_pedido === 'NUEVO') {
        const r = this._aMs(p.reservado_hasta);
        aparta = typeof r === 'number' && ahoraMs < r;
      }
      if (!aparta) continue;
      const items = estado.items.filter((it) => this._norm(it.pedido_id) === this._norm(p.pedido_id));
      if (items.length === 0) return { ok: false, mensaje: 'Pedido apartado sin Items.' };
      for (const it of items) {
        const c = this._num(it.cantidad);
        if (c === null || !Number.isInteger(c) || c <= 0) {
          return { ok: false, mensaje: 'Pedido apartado con Item de cantidad inválida.' };
        }
      }
    }
    return { ok: true };
  },

  // ---------------------------------------------------------------------
  // §5 crearPedido
  // ---------------------------------------------------------------------

  crearPedido(estado, datos, ahoraMs) {
    const salidaVacia = {
      pedido_id: null,
      estado_pedido: null,
      total_calculado_cop: 0,
      reservado_hasta: null,
      resumen: null,
    };

    if (!datos || typeof datos !== 'object') {
      return this._rechazo('Solicitud inválida.', salidaVacia);
    }

    // 1. Honeypot.
    if (!this._esVacio(datos.website_trap)) {
      return this._rechazo('No pudimos registrar tu pedido. Escríbenos por WhatsApp', salidaVacia);
    }

    // 2. idempotency_key: 16-64 chars, sin empezar por '-' ni por 'VR-',
    //    validado antes de buscar. El primer char es [A-Za-z0-9].
    const key = datos.idempotency_key;
    if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{15,63}$/.test(key) || key.indexOf('VR-') === 0) {
      return this._rechazo('idempotency_key inválida.', salidaVacia);
    }
    const existente = estado.pedidos.find((p) => this._trim(p.idempotency_key) === key);
    if (existente) {
      if (this._pedidoCompleto(existente)) {
        return this._reciboDe(estado, existente);
      }
      return this._completarPedidoIncompleto(estado, existente, datos, ahoraMs, salidaVacia);
    }

    const val = this._validarPayloadNuevo(estado, datos, ahoraMs, salidaVacia);
    if (!val.ok) return val;

    // §4: detención por stock inconsistente al leer stock.
    const chkMov = this._validarMovimientosMediano(estado);
    if (!chkMov.ok) return this._rechazo(chkMov.mensaje, salidaVacia);
    const chkApart = this._validarItemsApartados(estado, ahoraMs, null);
    if (!chkApart.ok) return this._rechazo(chkApart.mensaje, salidaVacia);

    // Construcción.
    const pedidoId = this._siguientePedidoId(estado);
    const disponible = this._disponible(estado, ahoraMs, null);
    const hayStock = disponible >= val.cantidad;
    const total = val.cantidad * val.precio;
    const resumen = this._resumen(val.cantidad, val.conPasas);
    const ttlMs = this._ttlMin(estado) * 60000;

    const insertar = { pedidos: [], items: [] };
    insertar.pedidos.push({
      pedido_id: pedidoId,
      cliente_nombre: this._blindarTexto(val.nombre),
      resumen: resumen,
      total_calculado_cop: total,
      metodo_previsto: datos.metodo_previsto,
      estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
      estado_pago: 'PENDIENTE',
      mensaje: '',
      telefono: val.tel,
      entrega_tipo: datos.entrega_tipo,
      apto_torre: val.aptoBlindado,
      canal: 'WEB',
      creado_en: ahoraMs,
      reservado_hasta: hayStock ? ahoraMs + ttlMs : '',
      entregado_en: '',
      nota_cliente: val.notaBlindada,
      alerta_enviada: '',
      idempotency_key: key,
      negocio_id: this.NEGOCIO_ID,
      atendido_por: '',
    });
    let itemNum = this._siguienteItemNum(estado);
    for (const v of this._itemsDeVariantes(val.cantidad, val.conPasas, val.precio)) {
      insertar.items.push(this._filaItem(pedidoId, itemNum++, v));
    }

    return {
      ok: true,
      mensaje: hayStock ? 'Pedido registrado.' : 'Sin stock: tu pedido queda en espera.',
      pedido_id: pedidoId,
      estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
      total_calculado_cop: total,
      reservado_hasta: hayStock ? ahoraMs + ttlMs : null,
      resumen: resumen,
      cambios: { insertar: insertar, actualizar: [] },
    };
  },

  // Valida §5 pasos 3-7. Devuelve { ok:true, campos... } o rechazo.
  _validarPayloadNuevo(estado, datos, ahoraMs, salidaVacia) {
    // 3. acepta_pedidos y precio (de Productos).
    if (!this._esVerdadero(estado.config.acepta_pedidos)) {
      return this._rechazo('No estamos recibiendo pedidos en este momento.', salidaVacia);
    }
    const precio = this._precio(estado);
    if (precio === null) {
      return this._rechazo('Precio no disponible.', salidaVacia);
    }

    // 4. Nombre y teléfono.
    const nombre = this._trim(typeof datos.cliente_nombre === 'string' ? datos.cliente_nombre : '');
    if (typeof nombre !== 'string' || nombre.length < 2 || nombre.length > 60) {
      return this._rechazo('El nombre debe tener entre 2 y 60 caracteres.', salidaVacia);
    }
    const tel = this._normalizarTelefono(datos.telefono);
    if (!tel) return this._rechazo('Teléfono inválido.', salidaVacia);

    // 5. entrega_tipo, metodo, apto/punto, nota.
    if (this.ENTREGA_TIPOS.indexOf(datos.entrega_tipo) === -1) {
      return this._rechazo('Tipo de entrega inválido.', salidaVacia);
    }
    if (this.METODOS.indexOf(datos.metodo_previsto) === -1) {
      return this._rechazo('Método de pago inválido.', salidaVacia);
    }
    let aptoBlindado = '';
    if (datos.entrega_tipo === 'APARTAMENTO' || datos.entrega_tipo === 'PUNTO_ENCUENTRO') {
      // Solo string o number finito; booleanos, objetos, NaN, Infinity -> rechazo.
      const bruto = datos.apto_torre;
      if (typeof bruto !== 'string' && !(typeof bruto === 'number' && isFinite(bruto))) {
        return this._rechazo('Apartamento/punto obligatorio (1 a 30).', salidaVacia);
      }
      const apto = this._trim(String(bruto));
      if (apto.length < 1 || apto.length > 30) {
        return this._rechazo('Apartamento/punto obligatorio (1 a 30).', salidaVacia);
      }
      if (datos.entrega_tipo === 'PUNTO_ENCUENTRO') {
        const puntos = this._puntosEncuentro(estado);
        if (puntos.length === 0 || puntos.indexOf(apto) === -1) {
          return this._rechazo('Punto de encuentro inválido.', salidaVacia);
        }
      }
      aptoBlindado = this._blindarTexto(apto);
    }
    let notaBlindada = '';
    if (!this._esVacio(datos.nota_cliente)) {
      // nota_cliente no vacía: solo string.
      if (typeof datos.nota_cliente !== 'string') {
        return this._rechazo('Nota inválida.', salidaVacia);
      }
      const nota = this._trim(datos.nota_cliente);
      if (nota.length > 200) return this._rechazo('La nota excede 200 caracteres.', salidaVacia);
      notaBlindada = this._blindarTexto(nota);
    }

    // 6. cantidad y cantidad_con_pasas.
    const maxVasos = this._maxVasos(estado);
    const cantidad = datos.cantidad;
    if (!this._esEnteroFinito(cantidad) || cantidad < 1 || cantidad > maxVasos) {
      return this._rechazo('Cantidad inválida.', salidaVacia);
    }
    // En crearPedido (§5/§2): solo undefined y null valen 0. '', ' ', booleanos,
    // texto o decimales se rechazan.
    const conPasas = (datos.cantidad_con_pasas === undefined || datos.cantidad_con_pasas === null)
      ? 0 : datos.cantidad_con_pasas;
    if (!this._esEnteroFinito(conPasas) || conPasas < 0 || conPasas > cantidad) {
      return this._rechazo('Cantidad con pasas inválida.', salidaVacia);
    }
    if (conPasas > 0 && !this._esVerdadero(estado.config.pasas_activas)) {
      return this._rechazo('Las pasas no están disponibles.', salidaVacia);
    }

    // 7. Un solo pedido activo WEB por teléfono.
    for (const p of estado.pedidos) {
      if (this._norm(p.canal) !== 'WEB') continue;
      if (!this._pedidoCompleto(p)) continue;
      if (this._normalizarTelefono(p.telefono) !== tel) continue;
      if (this._norm(p.estado_pedido) === 'EN_ESPERA') {
        return this._rechazo('Ya tienes un pedido activo con este teléfono.', salidaVacia);
      }
      if (this._norm(p.estado_pedido) === 'NUEVO') {
        const r = this._aMs(p.reservado_hasta);
        if (typeof r === 'number' && ahoraMs < r) {
          return this._rechazo('Ya tienes un pedido activo con este teléfono.', salidaVacia);
        }
      }
    }

    return { ok: true, precio, nombre, tel, aptoBlindado, notaBlindada, cantidad, conPasas };
  },

  _reciboDe(estado, p) {
    const total = this._num(p.total_calculado_cop);
    if (total === null || !(total > 0)) {
      return this._rechazo('El pedido existente tiene un total inválido.', {
        pedido_id: null, estado_pedido: null, total_calculado_cop: 0, reservado_hasta: null, resumen: null,
      });
    }
    const r = this._aMs(p.reservado_hasta);
    return {
      ok: true,
      mensaje: 'Pedido ya registrado.',
      pedido_id: p.pedido_id,
      estado_pedido: p.estado_pedido,
      total_calculado_cop: total,
      reservado_hasta: typeof r === 'number' ? r : null,
      resumen: p.resumen,
      cambios: { insertar: {}, actualizar: [] },
    };
  },

  // Completa un pedido web incompleto (estado_pedido vacío) §8.
  _completarPedidoIncompleto(estado, p, datos, ahoraMs, salidaVacia) {
    const pedidoId = p.pedido_id;
    const itemsExist = estado.items.filter((it) => this._norm(it.pedido_id) === this._norm(pedidoId));
    const ttlMs = this._ttlMin(estado) * 60000;

    if (itemsExist.length === 0) {
      // Sin Items: el payload pasa todas las validaciones de §5 como si fuera nuevo.
      const val = this._validarPayloadNuevo(estado, datos, ahoraMs, salidaVacia);
      if (!val.ok) return val;

      // §4: detención por stock inconsistente al leer stock.
      const chkMov = this._validarMovimientosMediano(estado);
      if (!chkMov.ok) return this._rechazo(chkMov.mensaje, salidaVacia);
      const chkApart = this._validarItemsApartados(estado, ahoraMs, pedidoId);
      if (!chkApart.ok) return this._rechazo(chkApart.mensaje, salidaVacia);

      const disponible = this._disponible(estado, ahoraMs, pedidoId);
      const hayStock = disponible >= val.cantidad;
      const total = val.cantidad * val.precio;
      const resumen = this._resumen(val.cantidad, val.conPasas);

      const insertar = { items: [] };
      let itemNum = this._siguienteItemNum(estado);
      for (const v of this._itemsDeVariantes(val.cantidad, val.conPasas, val.precio)) {
        insertar.items.push(this._filaItem(pedidoId, itemNum++, v));
      }
      const actualizar = [{
        hoja: 'Pedidos', pedido_id: pedidoId,
        cambios: {
          estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
          reservado_hasta: hayStock ? ahoraMs + ttlMs : '',
          total_calculado_cop: total,
          resumen: resumen,
        },
      }];
      return {
        ok: true, mensaje: 'Pedido completado.',
        pedido_id: pedidoId,
        estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
        total_calculado_cop: total,
        reservado_hasta: hayStock ? ahoraMs + ttlMs : null,
        resumen: resumen,
        cambios: { insertar: insertar, actualizar: actualizar },
      };
    }

    // Con Items: mandan ellos, no se agrega ninguno. Revalida §4 (lee stock).
    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje, salidaVacia);
    const chkApart = this._validarItemsApartados(estado, ahoraMs, pedidoId);
    if (!chkApart.ok) return this._rechazo(chkApart.mensaje, salidaVacia);

    const vi = this._validarItemsPedido(estado, pedidoId);
    if (!vi.ok) return this._rechazo(vi.mensaje, salidaVacia);
    const total = vi.total, vasos = vi.vasos, conPasasTotal = vi.conPasas;
    const resumen = this._resumen(vasos, conPasasTotal);
    const disponible = this._disponible(estado, ahoraMs, pedidoId);
    const hayStock = disponible >= vasos;

    const actualizar = [{
      hoja: 'Pedidos', pedido_id: pedidoId,
      cambios: {
        estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
        reservado_hasta: hayStock ? ahoraMs + ttlMs : '',
        total_calculado_cop: total,
        resumen: resumen,
      },
    }];
    return {
      ok: true, mensaje: 'Pedido completado.',
      pedido_id: pedidoId,
      estado_pedido: hayStock ? 'NUEVO' : 'EN_ESPERA',
      total_calculado_cop: total,
      reservado_hasta: hayStock ? ahoraMs + ttlMs : null,
      resumen: resumen,
      cambios: { insertar: {}, actualizar: actualizar },
    };
  },

  // ---------------------------------------------------------------------
  // §7 alEditar — Pedidos
  // ---------------------------------------------------------------------

  _buscarPedido(estado, pedidoId) {
    return estado.pedidos.find((p) => this._norm(p.pedido_id) === this._norm(pedidoId)) || null;
  },

  // Guarda de datos para las operaciones de pedido. null si está bien.
  _guardaDatosPedido(datos) {
    if (!datos || typeof datos !== 'object') return this._rechazo('Solicitud inválida.');
    return null;
  },

  // Guarda de datos para operaciones de hoja (coccion, envasar, ventaRapida).
  _guardaDatosFila(datos) {
    if (!datos || typeof datos !== 'object') return this._rechazo('Solicitud inválida.');
    if (!datos.fila || typeof datos.fila !== 'object') return this._rechazo('Fila inválida.');
    if (!this._esEnteroFinito(datos.filaNum) || datos.filaNum < 2) return this._rechazo('Número de fila inválido.');
    return null;
  },

  confirmar(estado, datos, ahoraMs) {
    const g = this._guardaDatosPedido(datos);
    if (g) return g;
    const p = this._buscarPedido(estado, datos.pedido_id);
    if (!p) return this._rechazo('Pedido no encontrado.');
    if (!this._pedidoCompleto(p)) return this._rechazo('Pedido incompleto.');
    const vi = this._validarItemsPedido(estado, p.pedido_id);
    if (!vi.ok) return this._rechazo(vi.mensaje);
    if (p.estado_pedido !== 'NUEVO' && p.estado_pedido !== 'EN_ESPERA') {
      return this._rechazo('Solo se confirma un pedido NUEVO o EN_ESPERA.');
    }
    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje);
    const chkApart = this._validarItemsApartados(estado, ahoraMs, p.pedido_id);
    if (!chkApart.ok) return this._rechazo(chkApart.mensaje);

    const vasos = vi.vasos;
    const disponible = this._disponible(estado, ahoraMs, p.pedido_id);
    if (disponible < vasos) return this._rechazo('No hay stock suficiente para confirmar.');

    return {
      ok: true,
      mensaje: 'Pedido confirmado.',
      cambios: {
        insertar: {},
        actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: { estado_pedido: 'CONFIRMADO' } }],
      },
    };
  },

  verificado(estado, datos, ahoraMs) {
    const g = this._guardaDatosPedido(datos);
    if (g) return g;
    const p = this._buscarPedido(estado, datos.pedido_id);
    if (!p) return this._rechazo('Pedido no encontrado.');
    if (!this._pedidoCompleto(p)) return this._rechazo('Pedido incompleto.');
    const vi = this._validarItemsPedido(estado, p.pedido_id);
    if (!vi.ok) return this._rechazo(vi.mensaje);

    const hayVerif = estado.pagos.some((pg) => this._norm(pg.pedido_id) === this._norm(p.pedido_id) && this._norm(pg.estado) === 'VERIFICADO');

    // Recuperación (§8): hay VERIFICADO en Pagos y estado_pago es PENDIENTE.
    if (hayVerif && p.estado_pago === 'PENDIENTE') {
      const chk = this._validarMovimientosMediano(estado);
      if (!chk.ok) return this._rechazo(chk.mensaje);
      return this._verificadoCompletarEstado(estado, p, ahoraMs, { insertar: {} }, vi.vasos);
    }

    if (p.estado_pago !== 'PENDIENTE') return this._rechazo('El pago no está pendiente.');
    if (p.estado_pedido === 'CANCELADO') return this._rechazo('El pedido está cancelado.');

    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje);

    // Camino normal: exigir total número finito > 0 antes de insertar Pagos.
    const total = this._num(p.total_calculado_cop);
    if (total === null || !(total > 0)) return this._rechazo('El pedido tiene un total inválido.');

    const pagoRow = {
      pago_id: this._siguientePagoId(estado),
      pedido_id: p.pedido_id,
      negocio_id: this.NEGOCIO_ID,
      registrado_en: ahoraMs,
      monto_cop: total,
      metodo_real: p.metodo_previsto,
      estado: 'VERIFICADO',
      referencia_manual: '',
    };
    return this._verificadoCompletarEstado(estado, p, ahoraMs, { insertar: { pagos: [pagoRow] } }, vi.vasos);
  },

  // Decide CONFIRMADO o aviso y arma la salida de verificado.
  // `vasos` ya validado por quien llama (vi.vasos).
  _verificadoCompletarEstado(estado, p, ahoraMs, parcial, vasos) {
    let nuevoEstado = p.estado_pedido;
    let mensaje = 'Pago verificado.';
    const cambiosPedido = { estado_pago: 'VERIFICADO' };

    // No promover si ya es CONFIRMADO, ENTREGADO o (en recuperación) CANCELADO.
    const fijo = p.estado_pedido === 'CONFIRMADO' || p.estado_pedido === 'ENTREGADO' || p.estado_pedido === 'CANCELADO';
    if (p.estado_pedido === 'CANCELADO') {
      mensaje = 'Pago verificado, pero el pedido está cancelado: debe devolverse.';
    } else if (!fijo) {
      // Va a leer stock: detener si otro pedido apartado tiene Items corruptos.
      const chkApart = this._validarItemsApartados(estado, ahoraMs, p.pedido_id);
      if (!chkApart.ok) return this._rechazo(chkApart.mensaje);
      const disponible = this._disponible(estado, ahoraMs, p.pedido_id);
      if (disponible >= vasos) {
        nuevoEstado = 'CONFIRMADO';
        cambiosPedido.estado_pedido = 'CONFIRMADO';
      } else {
        mensaje = 'Pago verificado, pero no hay stock: devolver o reprogramar.';
      }
    }
    return {
      ok: true,
      mensaje: mensaje,
      estado_pedido: nuevoEstado,
      cambios: {
        insertar: parcial.insertar || {},
        actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: cambiosPedido }],
      },
    };
  },

  entregar(estado, datos, ahoraMs) {
    const g = this._guardaDatosPedido(datos);
    if (g) return g;
    const p = this._buscarPedido(estado, datos.pedido_id);
    if (!p) return this._rechazo('Pedido no encontrado.');
    if (!this._pedidoCompleto(p)) return this._rechazo('Pedido incompleto.');
    // Validar Items ANTES de calcular faltan (un Item corrupto no debe dar faltan = 0).
    const vi = this._validarItemsPedido(estado, p.pedido_id);
    if (!vi.ok) return this._rechazo(vi.mensaje);

    const vasos = vi.vasos;
    const yaEntregados = this._vasosEntregados(estado, p.pedido_id);
    const faltan = vasos - yaEntregados;
    const hayEntrega = estado.movimientos.some((m) => this._norm(m.tipo) === 'ENTREGA' && this._norm(m.pedido_id) === this._norm(p.pedido_id));

    // Recuperación (§8): hay ENTREGA y (estado no ENTREGADO o falta entregado_en).
    if (hayEntrega && (p.estado_pedido !== 'ENTREGADO' || this._esVacio(p.entregado_en))) {
      if (faltan <= 0) {
        // Completar estados sin validar stock. Conservar entregado_en si ya es válido.
        const yaEntregadoEn = this._aMs(p.entregado_en);
        const entregadoEn = typeof yaEntregadoEn === 'number' ? yaEntregadoEn : ahoraMs;
        return {
          ok: true,
          mensaje: 'Entrega completada: estados actualizados.',
          cambios: {
            insertar: {},
            actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: { estado_pedido: 'ENTREGADO', entregado_en: entregadoEn } }],
          },
        };
      }
      // Recuperación parcial (faltan > 0): exige pago VERIFICADO y no CANCELADO
      // antes de validar stock y descontar solo la diferencia (§8).
      if (p.estado_pago !== 'VERIFICADO') return this._rechazo('El pago no está verificado.');
      if (p.estado_pedido === 'CANCELADO') return this._rechazo('El pedido está cancelado.');
      // Un pedido ENTREGADO sin entregado_en con pago VERIFICADO valida saldo vigente.
      const porSaldoVig = (p.estado_pedido === 'ENTREGADO' && this._esVacio(p.entregado_en));
      return this._entregarDescontar(estado, p, ahoraMs, faltan, porSaldoVig);
    }

    // Camino normal.
    if (p.estado_pago !== 'VERIFICADO') return this._rechazo('El pago no está verificado.');
    if (p.estado_pedido === 'CANCELADO') return this._rechazo('El pedido está cancelado.');
    if (p.estado_pedido === 'ENTREGADO') return this._rechazo('El pedido ya fue entregado.');

    return this._entregarDescontar(estado, p, ahoraMs, faltan, false);
  },

  _entregarDescontar(estado, p, ahoraMs, faltan, forzarSaldoVigente) {
    // §4: detención por stock inconsistente (camino normal y recuperación parcial).
    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje);
    const chkApart = this._validarItemsApartados(estado, ahoraMs, p.pedido_id);
    if (!chkApart.ok) return this._rechazo(chkApart.mensaje);

    const aparta = forzarSaldoVigente || this._vasosApartadosDe(estado, p, ahoraMs) > 0;
    if (aparta) {
      if (this._saldoVigente(estado, ahoraMs) < faltan) return this._rechazo('No hay saldo vigente suficiente para entregar.');
    } else {
      if (this._disponible(estado, ahoraMs, p.pedido_id) < faltan) return this._rechazo('No hay stock disponible para entregar.');
    }
    const reparto = this._repartirFEFO(estado, ahoraMs, faltan);
    if (!reparto.ok) return this._rechazo('No alcanza el stock para entregar.');

    let movNum = this._siguienteMovNum(estado);
    const movs = reparto.movimientos.map((m) => ({
      mov_id: 'M-' + this._rellenar(movNum++, 4),
      negocio_id: this.NEGOCIO_ID,
      creado_en: ahoraMs,
      tipo: 'ENTREGA',
      referencia_id: this.PRODUCTO_ID,
      lote_id: m.lote_id,
      pedido_id: p.pedido_id,
      cantidad: m.cantidad,
      costo_cop: '',
      nota: '',
    }));
    return {
      ok: true,
      mensaje: 'Pedido entregado.',
      cambios: {
        insertar: { movimientos: movs },
        actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: { estado_pedido: 'ENTREGADO', entregado_en: ahoraMs } }],
      },
    };
  },

  cancelar(estado, datos, ahoraMs) {
    const g = this._guardaDatosPedido(datos);
    if (g) return g;
    const p = this._buscarPedido(estado, datos.pedido_id);
    if (!p) return this._rechazo('Pedido no encontrado.');
    if (p.estado_pedido === 'CANCELADO') return this._rechazo('El pedido ya estaba cancelado.');
    if (p.estado_pedido === 'ENTREGADO') return this._rechazo('No se puede cancelar un pedido entregado.');
    if (p.estado_pago === 'VERIFICADO') return this._rechazo('No se puede cancelar un pedido con pago verificado.');
    // Un VERIFICADO sin devolver en Pagos también bloquea.
    const hayVerif = estado.pagos.some((pg) => this._norm(pg.pedido_id) === this._norm(p.pedido_id) && this._norm(pg.estado) === 'VERIFICADO');
    const hayDev = estado.pagos.some((pg) => this._norm(pg.pedido_id) === this._norm(p.pedido_id) && this._norm(pg.estado) === 'DEVUELTO');
    if (hayVerif && !hayDev) return this._rechazo('Hay un pago verificado sin devolver.');

    return {
      ok: true,
      mensaje: 'Pedido cancelado.',
      cambios: {
        insertar: {},
        actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: { estado_pedido: 'CANCELADO' } }],
      },
    };
  },

  devuelto(estado, datos, ahoraMs) {
    const g = this._guardaDatosPedido(datos);
    if (g) return g;
    const p = this._buscarPedido(estado, datos.pedido_id);
    if (!p) return this._rechazo('Pedido no encontrado.');
    if (!this._pedidoCompleto(p)) return this._rechazo('Pedido incompleto.');

    const hayDev = estado.pagos.some((pg) => this._norm(pg.pedido_id) === this._norm(p.pedido_id) && this._norm(pg.estado) === 'DEVUELTO');
    const estabaEntregado = p.estado_pedido === 'ENTREGADO';

    // Recuperación (§8): hay DEVUELTO y estado_pago no es DEVUELTO,
    // o estado_pedido no es CANCELADO ni ENTREGADO.
    if (hayDev && (p.estado_pago !== 'DEVUELTO' || (p.estado_pedido !== 'CANCELADO' && p.estado_pedido !== 'ENTREGADO'))) {
      const cambiosPedido = { estado_pago: 'DEVUELTO' };
      if (!estabaEntregado) cambiosPedido.estado_pedido = 'CANCELADO';
      return {
        ok: true,
        mensaje: 'Devolución completada en Pedidos.',
        cambios: {
          insertar: {},
          actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: cambiosPedido }],
        },
      };
    }

    if (p.estado_pago !== 'VERIFICADO') return this._rechazo('Solo se devuelve un pago verificado.');
    if (hayDev) return this._rechazo('La devolución ya estaba registrada.');

    const pagoVerif = estado.pagos.find((pg) => this._norm(pg.pedido_id) === this._norm(p.pedido_id) && this._norm(pg.estado) === 'VERIFICADO');
    let monto, metodo;
    if (pagoVerif) {
      // Exigir monto número finito > 0 (sin fallback).
      const mp = this._num(pagoVerif.monto_cop);
      if (mp === null || !(mp > 0)) return this._rechazo('El pago verificado tiene un monto inválido.');
      monto = mp;
      metodo = pagoVerif.metodo_real;
    } else {
      const tot = this._num(p.total_calculado_cop);
      if (tot === null || !(tot > 0)) return this._rechazo('El pedido tiene un total inválido.');
      monto = tot;
      metodo = p.metodo_previsto;
    }

    const pagoRow = {
      pago_id: this._siguientePagoId(estado),
      pedido_id: p.pedido_id,
      negocio_id: this.NEGOCIO_ID,
      registrado_en: ahoraMs,
      monto_cop: monto,
      metodo_real: metodo,
      estado: 'DEVUELTO',
      referencia_manual: '',
    };
    const cambiosPedido = { estado_pago: 'DEVUELTO' };
    if (!estabaEntregado) cambiosPedido.estado_pedido = 'CANCELADO';

    return {
      ok: true,
      mensaje: estabaEntregado ? 'Devolución registrada.' : 'Devolución registrada y pedido cancelado.',
      cambios: {
        insertar: { pagos: [pagoRow] },
        actualizar: [{ hoja: 'Pedidos', pedido_id: p.pedido_id, cambios: cambiosPedido }],
      },
    };
  },

  // ---------------------------------------------------------------------
  // §7 alEditar — Lotes
  // ---------------------------------------------------------------------

  coccion(estado, datos, ahoraMs) {
    const g = this._guardaDatosFila(datos);
    if (g) return g;
    const fila = datos.fila;
    if (!this._esVacio(fila.lote_id)) {
      return this._rechazo('La fila ya tiene lote_id: no cambia nada.');
    }
    const volumen = this._num(fila.volumen_neto_ml);
    if (volumen === null || !(volumen > 0)) {
      return this._rechazo('El volumen neto debe ser un número mayor que 0.');
    }
    const costo = this._num(fila.costo_total_lote_cop);
    if (costo === null || !(costo >= 0)) {
      return this._rechazo('El costo total del lote debe ser un número ≥ 0.');
    }
    let cocinado = ahoraMs;
    if (!this._esVacio(fila.cocinado_en)) {
      cocinado = this._aMs(fila.cocinado_en);
      if (typeof cocinado !== 'number') return this._rechazo('cocinado_en inválido.');
      if (cocinado > ahoraMs) return this._rechazo('cocinado_en no puede ser futuro.');
    }
    const loteId = this._siguienteLoteId(estado);
    const vence = cocinado + this._vidaUtilH(estado) * 3600000;
    return {
      ok: true,
      mensaje: 'Lote registrado.',
      lote_id: loteId,
      cambios: {
        insertar: {},
        actualizar: [{
          hoja: 'Lotes',
          fila: datos.filaNum,
          cambios: { lote_id: loteId, negocio_id: this.NEGOCIO_ID, cocinado_en: cocinado, vence_en: vence },
        }],
      },
    };
  },

  envasar(estado, datos, ahoraMs) {
    const g = this._guardaDatosFila(datos);
    if (g) return g;
    const fila = datos.fila;
    // §4: detención por stock inconsistente al leer/mover stock.
    const chkMov = this._validarMovimientosMediano(estado);
    if (!chkMov.ok) return this._rechazo(chkMov.mensaje);
    if (this._esVacio(this._norm(fila.lote_id))) return this._rechazo('La fila no tiene lote_id.');
    const lote = estado.lotes.find((l) => this._norm(l.lote_id) === this._norm(fila.lote_id));
    if (!lote) return this._rechazo('Lote inexistente.');
    if (!this._loteVigente(lote, ahoraMs)) return this._rechazo('El lote no está vigente.');
    if (this._loteEnvasado(estado, lote.lote_id)) return this._rechazo('El lote ya fue envasado.');

    const vasos = fila.vasos_a_envasar;
    if (!this._esEnteroFinito(vasos) || vasos <= 0) return this._rechazo('Los vasos a envasar deben ser un entero > 0.');

    const mlPorVaso = this._num(estado.config.ml_por_vaso);
    if (mlPorVaso === null || !(mlPorVaso > 0)) return this._rechazo('ml_por_vaso (Config) debe ser un número finito > 0.');

    const volumen = this._num(lote.volumen_neto_ml);
    if (volumen === null || !(volumen > 0)) return this._rechazo('volumen_neto_ml del lote inválido.');
    if (vasos * mlPorVaso > volumen) return this._rechazo('No se pueden envasar más vasos que el volumen del lote.');

    return {
      ok: true,
      mensaje: 'Lote envasado.',
      cambios: {
        insertar: {
          movimientos: [{
            mov_id: this._siguienteMovId(estado),
            negocio_id: this.NEGOCIO_ID,
            creado_en: ahoraMs,
            tipo: 'ENVASADO',
            referencia_id: this.PRODUCTO_ID,
            lote_id: this._norm(lote.lote_id),
            pedido_id: '',
            cantidad: vasos,
            costo_cop: '',
            nota: '',
          }],
        },
        actualizar: [],
      },
    };
  },

  // ---------------------------------------------------------------------
  // §7 alEditar — Venta_rapida
  // ---------------------------------------------------------------------

  ventaRapida(estado, datos, ahoraMs) {
    const g = this._guardaDatosFila(datos);
    if (g) return g;
    const fila = datos.fila;

    if (!this._esVacio(fila.procesado_en)) {
      return this._rechazo('La fila ya fue procesada.');
    }
    const inicio = this._aMs(estado.config.inicio_sistema);
    if (typeof inicio !== 'number') {
      return this._rechazo('Falta inicio_sistema o es inválido.');
    }
    let hora = this._aMs(fila.hora);
    if (hora === undefined) {
      return this._rechazo('La hora de la fila no es una fecha válida.');
    }
    if (hora !== null && hora < inicio) {
      return this._rechazo('Fila manual anterior al inicio del sistema.');
    }
    if (hora === null) {
      // hora vacía: se usa ahoraMs, pero rechazar si es anterior al inicio.
      if (ahoraMs < inicio) {
        return this._rechazo('Fila manual anterior al inicio del sistema.');
      }
      hora = ahoraMs;
    }

    const horaSeg = Math.floor(hora / 1000);
    const claveVR = 'VR-' + datos.filaNum + '-' + horaSeg;
    const tipo = this._norm(fila.tipo);

    if (tipo === 'VENTA') return this._vrVenta(estado, datos, ahoraMs, fila, hora, claveVR);
    if (tipo === 'SIN_STOCK') return this._vrSinStock(estado, datos, ahoraMs, fila, hora);
    if (tipo === 'MUESTRA') return this._vrMovimiento(estado, datos, ahoraMs, fila, hora, claveVR, 'MUESTRA');
    if (tipo === 'MERMA') return this._vrMovimiento(estado, datos, ahoraMs, fila, hora, claveVR, 'MERMA');
    if (tipo === 'AJUSTE') return this._vrMovimiento(estado, datos, ahoraMs, fila, hora, claveVR, 'AJUSTE');
    return this._rechazo('Tipo de Venta_rapida desconocido.');
  },

  _marcarFila(datos, hora, ahoraMs, extra) {
    const cambios = Object.assign({ hora: hora, procesado_en: ahoraMs }, extra || {});
    return { hoja: 'Venta_rapida', fila: datos.filaNum, cambios: cambios };
  },

  _vrVenta(estado, datos, ahoraMs, fila, hora, claveVR) {
    const existente = estado.pedidos.find((p) => this._trim(p.idempotency_key) === claveVR);

    // Un presencial CANCELADO no puede procesarse como venta (§8 / H6).
    if (existente && this._norm(existente.estado_pedido) === 'CANCELADO') {
      return this._rechazo('El pedido presencial fue cancelado; no se puede procesar como venta.');
    }

    // Pedido ya completo: solo marcar la fila si falta procesado_en (§8).
    if (existente && this._pedidoCompleto(existente)) {
      const total = this._num(existente.total_calculado_cop);
      if (total === null || !(total > 0)) return this._rechazo('La venta existente tiene un total inválido.');
      return {
        ok: true,
        mensaje: 'Venta ya registrada: fila marcada.',
        pedido_id: existente.pedido_id,
        total_cop: total,
        cambios: { insertar: {}, actualizar: [this._marcarFila(datos, hora, ahoraMs, { total_cop: total })] },
      };
    }

    const medioPago = this._norm(fila.medio_pago);

    // Reintento con pedido incompleto que YA tiene Items: mandan ellos.
    if (existente && !this._pedidoCompleto(existente) && this._tieneItems(estado, existente.pedido_id)) {
      const vi = this._validarItemsPedido(estado, existente.pedido_id);
      if (!vi.ok) return this._rechazo(vi.mensaje);
      const chk = this._validarMovimientosMediano(estado);
      if (!chk.ok) return this._rechazo(chk.mensaje);
      const resumen = this._resumen(vi.vasos, vi.conPasas);
      return this._vrVentaCompletar(estado, datos, ahoraMs, fila, hora, claveVR, existente, vi.total, resumen, vi.vasos);
    }

    // Camino con datos de la fila (venta nueva o incompleto sin Items).
    const precio = this._precio(estado);
    if (precio === null) return this._rechazo('Precio no disponible.');
    if (this.METODOS.indexOf(medioPago) === -1) return this._rechazo('Medio de pago inválido.');

    const cantidad = fila.cantidad;
    if (!this._esEnteroFinito(cantidad) || cantidad <= 0) return this._rechazo('La cantidad debe ser un entero > 0.');
    // §7: en VENTA, celda vacía ('', null, undefined) vale 0.
    const conPasas = this._esVacio(fila.cantidad_con_pasas) ? 0 : fila.cantidad_con_pasas;
    if (!this._esEnteroFinito(conPasas) || conPasas < 0 || conPasas > cantidad) return this._rechazo('Cantidad con pasas inválida.');

    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje);

    const total = cantidad * precio;
    const resumen = this._resumen(cantidad, conPasas);
    const variantes = this._itemsDeVariantes(cantidad, conPasas, precio);

    // Reintento incompleto sin Items: completar con estas variantes.
    if (existente && !this._pedidoCompleto(existente)) {
      return this._vrVentaCompletar(estado, datos, ahoraMs, fila, hora, claveVR, existente, total, resumen, cantidad, variantes);
    }

    // Venta nueva.
    const chkApart = this._validarItemsApartados(estado, ahoraMs, null);
    if (!chkApart.ok) return this._rechazo(chkApart.mensaje);
    const disponible = this._disponible(estado, ahoraMs, null);
    if (disponible < cantidad) return this._rechazo('No hay stock disponible para la venta.');
    const reparto = this._repartirFEFO(estado, ahoraMs, cantidad);
    if (!reparto.ok) return this._rechazo('No alcanza el stock para la venta.');

    const pedidoId = this._siguientePedidoId(estado);
    const insertar = { pedidos: [], items: [], pagos: [], movimientos: [] };
    insertar.pedidos.push(this._filaPedidoPresencial(pedidoId, fila, hora, total, resumen, claveVR));

    let itemNum = this._siguienteItemNum(estado);
    for (const v of variantes) {
      insertar.items.push(this._filaItem(pedidoId, itemNum++, v));
    }
    insertar.pagos.push(this._filaPagoPresencial(estado, pedidoId, hora, total, medioPago));

    let movNum = this._siguienteMovNum(estado);
    for (const m of reparto.movimientos) {
      insertar.movimientos.push(this._filaMovEntrega(movNum++, hora, m.lote_id, pedidoId, m.cantidad));
    }

    return {
      ok: true,
      mensaje: 'Venta registrada.',
      pedido_id: pedidoId,
      total_cop: total,
      cambios: { insertar: insertar, actualizar: [this._marcarFila(datos, hora, ahoraMs, { total_cop: total })] },
    };
  },

  // Completa un pedido presencial incompleto. `variantes` solo se usa si no hay Items.
  _vrVentaCompletar(estado, datos, ahoraMs, fila, hora, claveVR, p, total, resumen, vasosDestino, variantes) {
    const pedidoId = p.pedido_id;
    const insertar = { items: [], pagos: [], movimientos: [] };
    const medioPago = this._norm(fila.medio_pago);

    // Items: si no hay, crearlos a partir de variantes.
    if (!this._tieneItems(estado, pedidoId)) {
      let itemNum = this._siguienteItemNum(estado);
      for (const v of (variantes || [])) {
        insertar.items.push(this._filaItem(pedidoId, itemNum++, v));
      }
    }
    // Pago: solo falta si no hay fila VERIFICADO.
    const hayPagoVerif = estado.pagos.some((pg) => this._norm(pg.pedido_id) === this._norm(pedidoId) && this._norm(pg.estado) === 'VERIFICADO');
    if (!hayPagoVerif) {
      if (this.METODOS.indexOf(medioPago) === -1) return this._rechazo('Medio de pago inválido.');
      insertar.pagos.push(this._filaPagoPresencial(estado, pedidoId, hora, total, medioPago));
    }
    // ENTREGA: completar la diferencia.
    const entregados = this._vasosEntregados(estado, pedidoId);
    const faltan = vasosDestino - entregados;
    if (faltan > 0) {
      const chkApart = this._validarItemsApartados(estado, ahoraMs, null);
      if (!chkApart.ok) return this._rechazo(chkApart.mensaje);
      const disponible = this._disponible(estado, ahoraMs, null);
      if (disponible < faltan) return this._rechazo('No hay stock disponible para completar la venta.');
      const reparto = this._repartirFEFO(estado, ahoraMs, faltan);
      if (!reparto.ok) return this._rechazo('No alcanza el stock para completar la venta.');
      let movNum = this._siguienteMovNum(estado);
      for (const m of reparto.movimientos) {
        insertar.movimientos.push(this._filaMovEntrega(movNum++, hora, m.lote_id, pedidoId, m.cantidad));
      }
    }

    return {
      ok: true,
      mensaje: 'Venta completada.',
      pedido_id: pedidoId,
      total_cop: total,
      cambios: {
        insertar: insertar,
        actualizar: [
          { hoja: 'Pedidos', pedido_id: pedidoId, cambios: { estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', entregado_en: hora, total_calculado_cop: total, resumen: resumen } },
          this._marcarFila(datos, hora, ahoraMs, { total_cop: total }),
        ],
      },
    };
  },

  _filaPedidoPresencial(pedidoId, fila, hora, total, resumen, claveVR) {
    const atendido = typeof fila.atendido_por === 'string'
      ? this._blindarTexto(this._trim(fila.atendido_por)) : '';
    return {
      pedido_id: pedidoId,
      cliente_nombre: '',
      resumen: resumen,
      total_calculado_cop: total,
      metodo_previsto: this._norm(fila.medio_pago),
      estado_pedido: 'ENTREGADO',
      estado_pago: 'VERIFICADO',
      mensaje: '',
      telefono: '',
      entrega_tipo: 'RECOGER',
      apto_torre: '',
      canal: 'PRESENCIAL',
      creado_en: hora,
      reservado_hasta: '',
      entregado_en: hora,
      nota_cliente: '',
      alerta_enviada: '',
      idempotency_key: claveVR,
      negocio_id: this.NEGOCIO_ID,
      atendido_por: atendido,
    };
  },

  _filaPagoPresencial(estado, pedidoId, hora, total, metodo) {
    return {
      pago_id: this._siguientePagoId(estado),
      pedido_id: pedidoId,
      negocio_id: this.NEGOCIO_ID,
      registrado_en: hora,
      monto_cop: total,
      metodo_real: metodo,
      estado: 'VERIFICADO',
      referencia_manual: '',
    };
  },

  _filaMovEntrega(num, hora, loteId, pedidoId, cantidad) {
    return {
      mov_id: 'M-' + this._rellenar(num, 4),
      negocio_id: this.NEGOCIO_ID,
      creado_en: hora,
      tipo: 'ENTREGA',
      referencia_id: this.PRODUCTO_ID,
      lote_id: loteId,
      pedido_id: pedidoId,
      cantidad: cantidad,
      costo_cop: '',
      nota: '',
    };
  },

  _vrSinStock(estado, datos, ahoraMs, fila, hora) {
    const cantidad = fila.cantidad;
    if (!this._esEnteroFinito(cantidad) || cantidad <= 0) return this._rechazo('La cantidad debe ser un entero > 0.');
    return {
      ok: true,
      mensaje: 'Demanda sin stock registrada.',
      cambios: { insertar: {}, actualizar: [this._marcarFila(datos, hora, ahoraMs)] },
    };
  },

  _vrMovimiento(estado, datos, ahoraMs, fila, hora, claveVR, tipo) {
    // Coincidencia exacta de la clave: evita colisiones entre tipos y entre
    // VR-2-1000 y VR-2-10000 (la clave va al inicio seguida de fin o un espacio).
    const yaHecho = estado.movimientos.some((m) => {
      if (this._norm(m.tipo) !== tipo) return false;
      if (typeof m.nota !== 'string') return false;
      const n = m.nota.trim();
      return n === claveVR || n.indexOf(claveVR + ' ') === 0;
    });
    if (yaHecho) {
      // El movimiento ya existe: si falta procesado_en, solo marcar la fila (§8).
      return {
        ok: true,
        mensaje: 'Movimiento ya registrado: fila marcada.',
        cambios: { insertar: {}, actualizar: [this._marcarFila(datos, hora, ahoraMs)] },
      };
    }

    const cantidad = fila.cantidad;

    if (tipo === 'MUESTRA') {
      if (!this._esEnteroFinito(cantidad) || cantidad <= 0) return this._rechazo('La cantidad debe ser un entero > 0.');
      return this._movSimple(estado, datos, ahoraMs, hora, claveVR, {
        tipo: 'MUESTRA', referencia_id: 'VASITO_14', lote_id: '', cantidad: cantidad, nota: fila.nota,
      });
    }

    const chk = this._validarMovimientosMediano(estado);
    if (!chk.ok) return this._rechazo(chk.mensaje);

    if (tipo === 'MERMA') {
      if (!this._esEnteroFinito(cantidad) || cantidad <= 0) return this._rechazo('La cantidad debe ser un entero > 0.');
      const reparto = this._repartirMerma(estado, ahoraMs, cantidad);
      if (!reparto.ok) return this._rechazo('No alcanza el stock para la merma.');
      return this._movMultiLote(estado, datos, ahoraMs, hora, claveVR, 'MERMA', reparto.movimientos, fila.nota);
    }

    if (tipo === 'AJUSTE') {
      if (!this._esEnteroFinito(cantidad) || cantidad === 0) return this._rechazo('AJUSTE requiere un entero distinto de cero.');
      // nota obligatoria: solo string con contenido tras recortar.
      if (typeof fila.nota !== 'string' || fila.nota.trim().length === 0) return this._rechazo('AJUSTE requiere nota.');
      const nota = fila.nota.trim();
      if (cantidad > 0) {
        const lote = this._loteAjustePositivo(estado, ahoraMs);
        if (!lote) return this._rechazo('AJUSTE positivo sin lote vigente ya envasado.');
        return this._movMultiLote(estado, datos, ahoraMs, hora, claveVR, 'AJUSTE', [{ lote_id: this._norm(lote.lote_id), cantidad: cantidad }], nota);
      }
      const reparto = this._repartirFEFO(estado, ahoraMs, -cantidad);
      if (!reparto.ok) return this._rechazo('No alcanza el saldo vigente para el ajuste.');
      return this._movMultiLote(estado, datos, ahoraMs, hora, claveVR, 'AJUSTE', reparto.movimientos, nota);
    }

    return this._rechazo('Tipo de movimiento desconocido.');
  },

  _notaConClave(claveVR, notaUsuario) {
    // Solo se añade notaUsuario si es string con contenido tras recortar.
    if (typeof notaUsuario !== 'string') return claveVR;
    const n = notaUsuario.trim();
    return n.length > 0 ? claveVR + ' ' + n : claveVR;
  },

  _movSimple(estado, datos, ahoraMs, hora, claveVR, mov) {
    return {
      ok: true,
      mensaje: 'Movimiento registrado.',
      cambios: {
        insertar: {
          movimientos: [{
            mov_id: this._siguienteMovId(estado),
            negocio_id: this.NEGOCIO_ID,
            creado_en: hora,
            tipo: mov.tipo,
            referencia_id: mov.referencia_id,
            lote_id: mov.lote_id,
            pedido_id: '',
            cantidad: mov.cantidad,
            costo_cop: '',
            nota: this._notaConClave(claveVR, mov.nota),
          }],
        },
        actualizar: [this._marcarFila(datos, hora, ahoraMs)],
      },
    };
  },

  _movMultiLote(estado, datos, ahoraMs, hora, claveVR, tipo, movs, notaUsuario) {
    let movNum = this._siguienteMovNum(estado);
    const filas = movs.map((m, i) => ({
      mov_id: 'M-' + this._rellenar(movNum++, 4),
      negocio_id: this.NEGOCIO_ID,
      creado_en: hora,
      tipo: tipo,
      referencia_id: this.PRODUCTO_ID,
      lote_id: m.lote_id,
      pedido_id: '',
      cantidad: m.cantidad,
      costo_cop: '',
      nota: i === 0 ? this._notaConClave(claveVR, notaUsuario) : claveVR,
    }));
    return {
      ok: true,
      mensaje: 'Movimiento registrado.',
      cambios: { insertar: { movimientos: filas }, actualizar: [this._marcarFila(datos, hora, ahoraMs)] },
    };
  },
};

if (typeof module !== 'undefined') module.exports = { Dominio };
