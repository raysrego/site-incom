import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const { appointmentId } = await req.json();
  if (!appointmentId) return new Response('Missing appointmentId', { status: 400 });

  // 1. Busca o agendamento
  const { data: appt, error } = await supabaseAdmin
    .from('appointments')
    .select('id, appointment_type, patient_email, patient_name, meeting_room_id, appointment_date, start_time, doctor_id, doctors(name, specialty)')
    .eq('id', appointmentId)
    .maybeSingle();

  if (error || !appt) return new Response('Appointment not found', { status: 404 });
  if (appt.appointment_type !== 'online') return new Response('Not an online appointment', { status: 400 });
  if (!appt.patient_email) return new Response('Missing patient email', { status: 400 });

  // 2. Gera meeting_room_id se ainda não existir
  let roomId = appt.meeting_room_id;
  if (!roomId) {
    roomId = crypto.randomUUID();
    const { error: updErr } = await supabaseAdmin
      .from('appointments')
      .update({ meeting_room_id: roomId })
      .eq('id', appointmentId);
    if (updErr) return new Response('Failed to save room id', { status: 500 });
  }

  // 3. Gera magic link (cria usuário se não existir)
  const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email: appt.patient_email,
    options: {
      redirectTo: `${Deno.env.get('APP_URL')}/telemedicine/${appointmentId}`,
    },
  });
  if (linkErr || !linkData) return new Response('Failed to generate link', { status: 500 });

  const magicLink = linkData.properties.action_link;

  // 4. Envia e-mail (exemplo com Resend; troque pelo seu provedor)
  const emailRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Incom <contato@incom-slz.com.br>',
      to: appt.patient_email,
      subject: 'Sua teleconsulta na Incom — link de acesso',
      html: `
        <p>Olá, ${appt.patient_name.split(' ')[0]}.</p>
        <p>Sua teleconsulta com <strong>${appt.doctors?.name}</strong> (${appt.doctors?.specialty})
           está marcada para <strong>${appt.appointment_date} às ${appt.start_time.slice(0, 5)}</strong>.</p>
        <p><a href="${magicLink}" style="background:#087b63;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;">
          Entrar na sala de teleconsulta
        </a></p>
        <p>O link é pessoal e expira em 1 hora. Se precisar de um novo, entre em contato com a clínica.</p>
      `,
    }),
  });

  if (!emailRes.ok) {
    const txt = await emailRes.text();
    console.error('email send failed', txt);
    return new Response('Failed to send email', { status: 500 });
  }

  return new Response(JSON.stringify({ ok: true, roomId }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
