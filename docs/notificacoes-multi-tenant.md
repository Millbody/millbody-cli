# Ativação por build de loja

A criação de contas mantém o push pendente por padrão. Use o perfil de distribuição externo da conta. Omitir messagePush ou usar enabled falso mantém a build disponível sem o novo registro. A ativação depende também do cadastro do app e da conta no Rails. Mantenha os IDs de loja nas fichas atuais.

Acrescente somente o campo messagePush ao objeto android existente, usando o projeto de destino e o arquivo público do cliente. O caminho deve ser absoluto e externo ao projeto.

```json
{
  "messagePush": {
    "enabled": true,
    "environment": "production",
    "projectId": "projeto-destino",
    "googleServicesFile": "/caminho/externo/google-services.json"
  }
}
```

Para ios, repita o teamId que assina essa ficha. A equipe deve ter habilitado Push Notifications e provisionado o aplicativo antes da distribuição.

```json
{
  "messagePush": {
    "enabled": true,
    "environment": "production",
    "teamId": "EXAMPLE123"
  }
}
```

Valide com `millbody build --account exemplo --platform all --profile /caminho/externo/perfil.json --dry-run`. A simulação valida o perfil e o cliente Android. A build exige uma versão do app compatível com messagePush e grava somente o cliente do pacote selecionado no diretório temporário. O manifesto vincula o destino à submissão. Preserve o mesmo perfil em submit e release. Nunca inclua chave APNs ou conta de serviço FCM no app ou no perfil. Para interromper entregas de builds já distribuídas, desative a autorização no servidor.
