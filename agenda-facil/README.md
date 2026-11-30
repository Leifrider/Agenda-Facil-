# Agenda Fácil — MVP

Aplicação de agendamento de salas e recursos do tipo horário. Front-end em HTML/CSS/JavaScript puro (ES Modules), Supabase para autenticação e PostgreSQL, e Vercel para hospedagem. Não há framework nem etapa de build.

## 1. Configurar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com/).
2. Abra **SQL Editor**, cole e execute `supabase/schema.sql`.
3. Em **Authentication → Providers → Email**, mantenha o provedor de e-mail habilitado. A confirmação por e-mail pode ficar ligada; nesse caso, a pessoa confirma o cadastro antes do primeiro login.
4. Cadastre uma conta pela tela da aplicação. O trigger cria automaticamente seu perfil e o papel `user`.
5. Para transformar uma conta em administradora, execute no SQL Editor (troque o e-mail):

   ```sql
   update public.user_roles
   set role = 'admin'
   where user_id = (
     select id from auth.users where email = 'admin@exemplo.com'
   );
   ```

6. Para adicionar ou renomear salas/horários, edite a tabela `public.resources` pelo Table Editor ou SQL. Use `kind = 'room'` para salas e `kind = 'time_slot'` para recursos do tipo horário. `is_active = false` oculta um recurso sem apagar o histórico de reservas.

O script cria dois exemplos de sala e dois exemplos de horário. Ajuste-os ao seu cenário.

## 2. Executar localmente

1. Copie `config.local.js.example` para `config.local.js`.
2. Preencha `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` com a URL do projeto e a chave pública `sb_publishable_...` mostradas nas configurações/API Keys do Supabase. Em um projeto legado, pode substituir a constante pela `SUPABASE_ANON_KEY`.
3. Na pasta do projeto, inicie um servidor estático, por exemplo:

   ```bash
   python -m http.server 5500
   ```

4. Acesse `http://localhost:5500`.

O arquivo `config.local.js` está no `.gitignore` para evitar que a configuração local seja enviada ao repositório. Não é uma chave secreta: a chave pública/anon é destinada ao navegador e deve sempre ser protegida por RLS.

## 3. Deploy na Vercel

1. Envie a pasta do projeto para um repositório Git e importe-o na Vercel.
2. Em **Project → Settings → Environment Variables**, crie:
   - `SUPABASE_URL`: URL do projeto Supabase.
   - `SUPABASE_PUBLISHABLE_KEY`: chave pública `sb_publishable_...` do Supabase. Em projetos que ainda usam a chave legada, pode usar `SUPABASE_ANON_KEY` com a chave `anon`.
3. Faça o deploy. Não configure comando de build nem diretório de saída: o conteúdo é estático e `api/config.js` é publicado como uma Vercel Function.
4. Depois de alterar as variáveis de ambiente, gere um novo deployment.

**Nunca** configure `service_role` ou uma secret key no front-end, em `config.local.js` ou em uma resposta da função `/api/config`. A função lê e retorna somente URL e chave pública.

## 4. Regras importantes

- A consulta visual de disponibilidade retorna somente `resource_id`, `start_at` e `end_at` de reservas confirmadas. Título e proprietário não são expostos a outros usuários.
- Usuários comuns consultam e gerenciam apenas seus agendamentos. Administradores podem consultar e gerenciar todos.
- Cancelar altera `status` para `cancelled`; não há exclusão física no MVP.
- Os intervalos são semiabertos (`[início, fim)`). Reservas consecutivas, como 09:00–10:00 e 10:00–11:00, são permitidas.
- O JavaScript verifica conflitos antes de gravar. A restrição `bookings_no_overlap` no PostgreSQL é a proteção definitiva contra concorrência.
- A disponibilidade mostra períodos com reservas. Como o MVP não modela expediente, pausas ou duração padrão, “sem reservas registradas” não significa que exista um horário comercial configurado.

## 5. Arquivos

- `index.html`: estrutura semântica e formulários.
- `styles.css`: layout responsivo e foco acessível.
- `app.js`: autenticação, leitura/escrita, checagem prévia e renderização dia/semana.
- `api/config.js`: entrega somente as configurações públicas via variáveis de ambiente da Vercel.
- `supabase/schema.sql`: tabelas, índices, extensão, constraint, funções, trigger, permissões e políticas RLS.
