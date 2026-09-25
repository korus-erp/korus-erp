# Separar transações globais e tenant-scoped

O Korus expõe contratos distintos para transações administrativas globais e transações vinculadas a uma Empresa. Operações tenant-scoped exigem o identificador validado da Empresa e aplicam seu contexto na mesma transação e conexão das consultas; o cliente Prisma permanece restrito à infraestrutura, evitando que módulos de negócio contornem essa fronteira por conveniência.
