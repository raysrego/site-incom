import { createClient } from "npm:@supabase/supabase-js@2.112.3";

// CORS headers definidos manualmente para evitar dependência de importações
// internas que mudam entre versões do SDK do Supabase.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

interface DoctorRequest {
  name: string;
  crm: string;
  specialty: string;
  email: string;
  password: string;
}

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  // Preflight CORS — responde 200 antes de qualquer lógica
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // Só aceita POST após o preflight
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return jsonResponse({ error: "Unauthorized" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: "Service unavailable" }, 503);
    }

    // 1. Valida quem está chamando
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: callerData, error: callerError } =
      await callerClient.auth.getUser();
    if (callerError || !callerData.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    // 2. Confere se é admin
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", callerData.user.id)
      .maybeSingle();
    if (profileError || profile?.role !== "admin") {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    // 3. Parse do body (isolado para retornar 400 em JSON inválido)
    let payload: DoctorRequest;
    try {
      payload = (await req.json()) as DoctorRequest;
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const name = payload.name?.trim();
    const crm = payload.crm?.trim();
    const specialty = payload.specialty?.trim();
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password;

    if (
      !name ||
      !crm ||
      !specialty ||
      !email ||
      !password ||
      password.length < 6
    ) {
      return jsonResponse({ error: "Invalid data" }, 400);
    }

    // 4. Cria o usuário no Auth
    const { data: createdUser, error: userError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: name },
      });
    if (userError || !createdUser.user) {
      return jsonResponse(
        { error: userError?.message ?? "Unable to create account" },
        400,
      );
    }

    const userId = createdUser.user.id;

    // 5. Atualiza o profile
    const { error: profileUpdateError } = await adminClient
      .from("profiles")
      .update({ full_name: name, role: "doctor" })
      .eq("id", userId);

    if (profileUpdateError) {
      await adminClient.auth.admin.deleteUser(userId);
      return jsonResponse({ error: "Unable to update profile" }, 400);
    }

    // 6. Insere na tabela doctors
    const { data: doctor, error: doctorError } = await adminClient
      .from("doctors")
      .insert({ user_id: userId, name, crm, specialty })
      .select("*")
      .maybeSingle();

    if (doctorError || !doctor) {
      // Rollback: remove o usuário criado para não deixar lixo
      await adminClient.auth.admin.deleteUser(userId);
      return jsonResponse(
        { error: doctorError?.message ?? "Unable to create doctor" },
        400,
      );
    }

    return jsonResponse({ doctor });
  } catch (error) {
    console.error("create doctor failed", error);
    return jsonResponse({ error: "Unable to create doctor" }, 500);
  }
});
