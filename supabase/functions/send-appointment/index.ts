import { SmtpClient } from "npm:@orama/smtp-client@2.1.3";

// CORS: inclui apikey e x-client-info, que o supabase-js envia por padrão.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

interface AppointmentData {
  fullName: string;
  birthDate: string;
  insurance: string;
  appointmentType: "online" | "inperson";
  phone: string;
  specialty: string;
  date: string;
  time: string;
}

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

// Campos obrigatórios para compor o e-mail.
const REQUIRED_FIELDS: (keyof AppointmentData)[] = [
  "fullName",
  "birthDate",
  "insurance",
  "appointmentType",
  "phone",
  "specialty",
  "date",
  "time",
];

Deno.serve(async (req: Request) => {
  // Preflight — precisa devolver 200 explicitamente (não 204, não sem status).
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    // 1) Parse isolado — JSON inválido deve ser 400, não 500.
    let payload: { appointmentData?: AppointmentData };
    try {
      payload = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const appointmentData = payload.appointmentData;

    // 2) Validação de campos obrigatórios.
    if (
      !appointmentData ||
      REQUIRED_FIELDS.some((field) => {
        const value = appointmentData[field];
        return typeof value !== "string" || value.trim() === "";
      }) ||
      (appointmentData.appointmentType !== "online" &&
        appointmentData.appointmentType !== "inperson")
    ) {
      return jsonResponse({ error: "Invalid appointment data" }, 400);
    }

    // 3) SMTP precisa estar configurado — falha explícita em vez de senha vazia.
    const smtpPassword = Deno.env.get("SMTP_PASSWORD");
    if (!smtpPassword) {
      console.error("SMTP_PASSWORD secret is not set");
      return jsonResponse({ error: "Email service unavailable" }, 503);
    }

    const smtp = new SmtpClient({
      host: "smtp.gmail.com",
      port: 587,
      auth: {
        user: "agendamentoincom@gmail.com",
        pass: smtpPassword,
      },
    });

    const emailBody = `
✅ Nova Solicitação de Agendamento ✅

Nome: ${appointmentData.fullName}
Data de Nascimento: ${appointmentData.birthDate}
Convênio: ${appointmentData.insurance}
Tipo de Consulta: ${
      appointmentData.appointmentType === "online" ? "Online" : "Presencial"
    }
Telefone: ${appointmentData.phone}
Especialidade: ${appointmentData.specialty}
Data: ${appointmentData.date}
Horário: ${appointmentData.time}
    `.trim();

    await smtp.send({
      from: "agendamentoincom@gmail.com",
      to: "agendamentoincom@gmail.com",
      subject: `Nova Consulta - ${appointmentData.fullName}`,
      content: emailBody,
    });

    return jsonResponse({ message: "Agendamento enviado com sucesso" });
  } catch (error) {
    console.error("Erro ao processar agendamento:", error);
    return jsonResponse({ error: "Erro ao processar agendamento" }, 500);
  }
});
