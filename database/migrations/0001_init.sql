-- SGS Cloud — esquema canónico PROVISIONAL
-- NOTA: este esquema es una hipótesis de trabajo basada en lo que una
-- agencia de seguros típicamente necesita. Se ajustará cuando se tenga
-- la documentación real de la API de Softseguros (Fase 0 de descubrimiento).
-- La capa `raw_softseguros` preserva TODO lo recibido para reproceso.

BEGIN;

-- ── Catálogos y actores ─────────────────────────────────────────────
CREATE TABLE aseguradoras (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      TEXT NOT NULL UNIQUE,
  nit         TEXT,
  activo      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ramos (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo      TEXT NOT NULL UNIQUE,
  nombre      TEXT NOT NULL,
  categoria   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE asesores (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      TEXT NOT NULL,
  email       TEXT UNIQUE,
  activo      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Roles: admin (edita todo) · asesor (su producción + bitácora) · lector (solo lectura)
CREATE TABLE usuarios (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre        TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol           TEXT NOT NULL CHECK (rol IN ('admin','asesor','lector')),
  asesor_id     UUID REFERENCES asesores(id) ON DELETE SET NULL,
  activo        BOOLEAN NOT NULL DEFAULT true,
  ultimo_login  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Datos de negocio (canónicos) ────────────────────────────────────
CREATE TABLE clientes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_doc        TEXT NOT NULL,
  numero_doc      TEXT NOT NULL,
  nombre          TEXT NOT NULL,
  email           TEXT,
  telefono        TEXT,
  ciudad          TEXT,
  departamento    TEXT,
  softseguros_id  TEXT UNIQUE,
  raw             JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tipo_doc, numero_doc)
);

CREATE TABLE polizas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_poliza   TEXT NOT NULL,
  cliente_id      UUID REFERENCES clientes(id) ON DELETE SET NULL,
  aseguradora_id  UUID NOT NULL REFERENCES aseguradoras(id),
  ramo_id         UUID REFERENCES ramos(id),
  asesor_id       UUID REFERENCES asesores(id) ON DELETE SET NULL,
  estado          TEXT NOT NULL DEFAULT 'vigente'
                  CHECK (estado IN ('vigente','cancelada','vencida','pendiente')),
  fecha_emision   DATE,
  fecha_inicio    DATE,
  fecha_fin       DATE,
  prima_neta      NUMERIC(14,2) NOT NULL DEFAULT 0,
  prima_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
  moneda          TEXT NOT NULL DEFAULT 'COP',
  softseguros_id  TEXT UNIQUE,
  raw             JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (aseguradora_id, numero_poliza)
);
CREATE INDEX idx_polizas_fecha_emision ON polizas (fecha_emision);
CREATE INDEX idx_polizas_asesor       ON polizas (asesor_id);
CREATE INDEX idx_polizas_aseguradora  ON polizas (aseguradora_id);
CREATE INDEX idx_polizas_ramo         ON polizas (ramo_id);
CREATE INDEX idx_polizas_cliente      ON polizas (cliente_id);

CREATE TABLE pagos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poliza_id       UUID NOT NULL REFERENCES polizas(id) ON DELETE CASCADE,
  fecha           DATE NOT NULL,
  valor           NUMERIC(14,2) NOT NULL,
  estado          TEXT NOT NULL DEFAULT 'pagado'
                  CHECK (estado IN ('pagado','pendiente','rechazado','anulado')),
  comision_pct    NUMERIC(5,2),
  comision_valor  NUMERIC(14,2),
  referencia      TEXT,
  softseguros_id  TEXT UNIQUE,
  raw             JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pagos_fecha ON pagos (fecha);
CREATE INDEX idx_pagos_poliza ON pagos (poliza_id);

-- ── Gestión interna (SSOT propio) ────────────────────────────────────
CREATE TABLE metas (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo          DATE NOT NULL,               -- primer día del mes/periodo
  tipo_base        TEXT NOT NULL DEFAULT 'prima_neta'
                   CHECK (tipo_base IN ('prima_neta','recaudo','comision')),
  valor_objetivo   NUMERIC(14,2) NOT NULL CHECK (valor_objetivo > 0),
  alcance          TEXT NOT NULL DEFAULT 'global'
                   CHECK (alcance IN ('global','aseguradora','ramo','asesor',
                                     'aseguradora_ramo','ramo_asesor','aseguradora_asesor')),
  aseguradora_id   UUID REFERENCES aseguradoras(id) ON DELETE CASCADE,
  ramo_id          UUID REFERENCES ramos(id) ON DELETE CASCADE,
  asesor_id        UUID REFERENCES asesores(id) ON DELETE CASCADE,
  umbral_verde     NUMERIC(5,2) NOT NULL DEFAULT 90,
  umbral_amarillo  NUMERIC(5,2) NOT NULL DEFAULT 70,
  umbral_naranja   NUMERIC(5,2) NOT NULL DEFAULT 50,
  cerrada          BOOLEAN NOT NULL DEFAULT false,
  cerrada_at       TIMESTAMPTZ,
  created_by       UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_metas_periodo ON metas (periodo);

-- Bitácora de incidencias / conocimiento operativo
CREATE TABLE incidencias (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo        TEXT NOT NULL,
  descripcion   TEXT,
  causa_raiz    TEXT,
  solucion      TEXT,
  estado        TEXT NOT NULL DEFAULT 'abierta'
                CHECK (estado IN ('abierta','en_proceso','resuelta','cerrada')),
  severidad     TEXT NOT NULL DEFAULT 'media'
                CHECK (severidad IN ('baja','media','alta','critica')),
  fecha         DATE NOT NULL DEFAULT CURRENT_DATE,
  creado_por    UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  poliza_id     UUID REFERENCES polizas(id) ON DELETE SET NULL,
  cliente_id    UUID REFERENCES clientes(id) ON DELETE SET NULL,
  tags          TEXT[] NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_incidencias_fecha  ON incidencias (fecha);
CREATE INDEX idx_incidencias_estado ON incidencias (estado);

-- Leads (web pública futura / ingreso manual)
CREATE TABLE leads (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre         TEXT NOT NULL,
  email          TEXT,
  telefono       TEXT,
  mensaje        TEXT,
  origen         TEXT NOT NULL DEFAULT 'manual'
                 CHECK (origen IN ('manual','formulario','link_pago','cotizador','referido')),
  canal          TEXT,
  utm_source     TEXT,
  utm_medium     TEXT,
  utm_campaign   TEXT,
  estado         TEXT NOT NULL DEFAULT 'nuevo'
                 CHECK (estado IN ('nuevo','contactado','enviado_softseguros',
                                   'convertido','descartado')),
  asesor_id      UUID REFERENCES asesores(id) ON DELETE SET NULL,
  cliente_id     UUID REFERENCES clientes(id) ON DELETE SET NULL,
  ip_hash        TEXT,
  notas          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_leads_estado ON leads (estado);
CREATE INDEX idx_leads_fecha  ON leads (created_at);

-- Idempotencia de eventos externos (webhooks, ingesta de leads)
CREATE TABLE ingesta_eventos (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fuente           TEXT NOT NULL,               -- 'web_publica', 'softseguros', 'siigo'
  idempotency_key  TEXT NOT NULL,
  payload          JSONB NOT NULL,
  procesado        BOOLEAN NOT NULL DEFAULT false,
  error            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (fuente, idempotency_key)
);

-- Staging raw: TODO lo que llega de Softseguros, tal cual
CREATE TABLE raw_softseguros (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint      TEXT NOT NULL,
  external_id   TEXT,
  payload       JSONB NOT NULL,
  hash          TEXT NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (endpoint, external_id)
);

-- Log de sincronizaciones ETL
CREATE TABLE sync_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job         TEXT NOT NULL,
  estado      TEXT NOT NULL CHECK (estado IN ('ok','parcial','error')),
  inicio      TIMESTAMPTZ NOT NULL,
  fin         TIMESTAMPTZ,
  registros   INTEGER NOT NULL DEFAULT 0,
  detalle     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Configuración clave-valor (reglas de negocio parametrizables)
CREATE TABLE configuracion (
  clave      TEXT PRIMARY KEY,
  valor      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMIT;
