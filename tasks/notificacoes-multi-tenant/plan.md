# Notificações de Mensagens na distribuição

## 0. SCOPE
Etapa CLI da proposta multi-tenant aprovada. Os perfis externos continuam opcionais para push. Sem envio ou publicação.

## 1. REQUIREMENTS
Preservar a ficha de loja e o comportamento de perfis sem push. Impedir divergência de pacote, time ou projeto e vazamento de segredos. Não provisionar contas automaticamente.

## 2. DESIGN
Validar messagePush no perfil por plataforma antes da build. Limitar a produção nas builds de loja. Projetar apenas dados públicos do cliente Android no snapshot. Reutilizar app.json e vincular manifesto ao destino. A sessão no backend autoriza cada conta.

## 3. TASKS
- [ ] Validar e preparar configuração temporária.
- [ ] Testar isolamento e compatibilidade e documentar uso.
