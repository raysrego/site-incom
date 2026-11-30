import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  try {
    const { appointmentId } = await req.json();
    if (!appointmentId) return new Response('Missing appointmentId', { status: 400, headers: corsHeaders });

    const { data: appt, error } = await supabaseAdmin
      .from('appointments')
      .select('id, appointment_type, patient_email, patient_name, meeting_room_id, appointment_date, start_time, doctors(name, specialty)')
      .eq('id', appointmentId)
      .maybeSingle();

    if (error || !appt) return new Response('Appointment not found', { status: 404, headers: corsHeaders });
    if (appt.appointment_type !== 'online') return new Response('Not an online appointment', { status: 400, headers: corsHeaders });

    // Gera meeting_room_id se não existir
    let roomId = appt.meeting_room_id;
    if (!roomId) {
      roomId = crypto.randomUUID();
      await supabaseAdmin.from('appointments').update({ meeting_room_id: roomId }).eq('id', appointmentId);
    }

    // TRATAMENTO PARA PACIENTE SEM E-MAIL:
    // Se não tem e-mail, usamos um e-mail genérico baseado no ID da sala para o Supabase Auth.
    // Isso permite gerar o link e a recepção envia via WhatsApp.
    const targetEmail = appt.patient_email || `paciente-${roomId}@incom-telemedicina.com.br`;
    
    const appUrl = Deno.env.get('APP_URL') ?? 'https://site-incom.vercel.app';
    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail,
      options: { redirectTo: `${appUrl}/telemedicine/${appointmentId}` },
    });

    if (linkErr || !linkData) {
      console.error('generateLink failed', linkErr);
      return new Response('Failed to generate link', { status: 500, headers: corsHeaders });
    }

    const magicLink = linkData.properties.action_link;
    let emailOk = false;

    // Só tenta enviar e-mail se o paciente REALMENTE tiver um e-mail cadastrado
    if (appt.patient_email) {
      try {
        const resendKey = Deno.env.get('RESEND_API_KEY');
        if (resendKey) {
          const emailRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'Incom <contato@incom-slz.com.br>',
              to: appt.patient_email,
              subject: 'Sua teleconsulta na Incom — link de acesso',
              html: `
                <p>Olá, ${appt.patient_name.split(' ')[0]}.</p>
                <p>Sua teleconsulta com <strong>${appt.doctors?.name}</strong> está marcada para <strong>${appt.appointment_date} às ${appt.start_time.slice(0, 5)}</strong>.</p>
                <p><a href="${magicLink}" style="background:#087b63;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;">Entrar na sala</a></p>
              `,
            }),
          });
          if (emailRes.ok) emailOk = true;
        }
      } catch (e) {
        console.error('email send exception', e);
      }
    }

    return new Response(
      JSON.stringify({ ok: true, roomId, magicLink, emailOk, hasEmail: !!appt.patient_email }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), { status: 500, headers: corsHeaders });
  }
});
