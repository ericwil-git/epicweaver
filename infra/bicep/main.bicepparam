using './main.bicep'

param namePrefix = 'epicweaver'
param environmentName = 'dev'
param postgresAdminUser = 'epicweaver'
// Provide securely at deploy time, e.g.:
//   az deployment group create -g <rg> -f main.bicep -p main.bicepparam \
//     -p postgresAdminPassword=$POSTGRES_PASSWORD
param postgresAdminPassword = readEnvironmentVariable('POSTGRES_PASSWORD', '')
