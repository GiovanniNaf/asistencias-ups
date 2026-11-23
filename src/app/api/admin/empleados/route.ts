import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { PIN_VALIDO, cifrarPin, esAdmin, hashPin } from '@/lib/seguridad';

const DIAS_REVISION_TELEFONOS = 7;

const noAutorizado = () => NextResponse.json({ error: 'No autorizado.' }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!(await esAdmin(req))) return noAutorizado();

  const desde = new Date(Date.now() - DIAS_REVISION_TELEFONOS * 86400000).toISOString().slice(0, 10);
  const [{ data, error }, { data: entradas, error: errEntradas }] = await Promise.all([
    supabaseAdmin()
      .from('empleados')
      .select('id, nombre, activo, device_token, pin_cifrado, bloqueado_hasta, created_at')
      .order('nombre'),
    supabaseAdmin().from('asistencia').select('empleado_id, device_id').gte('fecha', desde),
  ]);

  if (error || errEntradas) return NextResponse.json({ error: (error ?? errEntradas)!.message }, { status: 500 });

  // Teléfonos distintos con los que cada empleado registró su entrada en los últimos días
  const telefonos = new Map<string, Set<string>>();
  for (const { empleado_id, device_id } of entradas) {
    if (!empleado_id || !device_id) continue;
    if (!telefonos.has(empleado_id)) telefonos.set(empleado_id, new Set());
    telefonos.get(empleado_id)!.add(device_id);
  }

  // No se envían el token del dispositivo ni el PIN cifrado al navegador, solo si existen
  const empleados = data.map(({ device_token, pin_cifrado, ...resto }) => ({
    ...resto,
    tieneDispositivo: !!device_token,
    pinVisible: !!pin_cifrado,
    telefonosRecientes: telefonos.get(resto.id)?.size ?? 0,
  }));
  return NextResponse.json({ empleados });
}

export async function POST(req: NextRequest) {
  if (!(await esAdmin(req))) return noAutorizado();

  const { nombre, pin } = await req.json().catch(() => ({}));
  if (typeof nombre !== 'string' || !nombre.trim()) {
    return NextResponse.json({ error: 'Escribe el nombre del empleado.' }, { status: 400 });
  }
  if (typeof pin !== 'string' || !PIN_VALIDO.test(pin)) {
    return NextResponse.json({ error: 'El PIN debe tener de 4 a 6 dígitos.' }, { status: 400 });
  }

  const { error } = await supabaseAdmin()
    .from('empleados')
    .insert({ nombre: nombre.trim().replace(/\s+/g, ' '), pin_hash: await hashPin(pin), pin_cifrado: cifrarPin(pin) });

  if (error) {
    const mensaje = error.code === '23505' ? 'Ya existe un empleado con ese nombre.' : error.message;
    return NextResponse.json({ error: mensaje }, { status: 400 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
