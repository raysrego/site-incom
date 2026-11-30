import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const payload = await req.json();
    const { name, crm, specialty, email, password } = payload;

    console.log("1. Iniciando criação para o email:", email);

    // Cria o usuário
    const { data: createdUser, error: userError } = await adminClient.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name }
    });

    if (userError) {
      console.error("ERRO NO AUTH:", userError.message);
      return jsonResponse({ error: "Erro ao criar Auth: " + userError.message }, 400);
    }
    const userId = createdUser.user.id;
    console.log("2. Usuário Auth criado com ID:", userId);

    // Tenta atualizar o profile
    const { error: profileError } = await adminClient
      .from("profiles")
      .update({ full_name: name, role: "doctor" })
      .eq("id", userId);

    if (profileError) {
      console.error("ERRO NO PROFILE:", profileError);
      // Não vamos deletar o usuário ainda para você ver o erro no log
      return jsonResponse({ error: "Erro na tabela profiles: " + profileError.message }, 400);
    }
    console.log("3. Profile atualizado com sucesso");

    // Tenta inserir na tabela doctors
    const { data: doctor, error: doctorError } = await adminClient
      .from("doctors")
      .insert({ user_id: userId, name, crm, specialty })
      .select().maybeSingle();

    if (doctorError) {
      console.error("ERRO NA TABELA DOCTORS:", doctorError);
      return jsonResponse({ error: "Erro na tabela doctors: " + doctorError.message }, 400);
    }
    console.log("4. Médico inserido com sucesso:", doctor.id);

    return jsonResponse({ doctor });
  } catch (error) {
    console.error("ERRO FATAL:", error.message);
    return jsonResponse({ error: "Erro inesperado: " + error.message }, 500);
  }
});
