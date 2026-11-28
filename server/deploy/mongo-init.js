// Runs once, when the database starts empty: the API's own account, allowed only the welambot database.
const password = process.env.MONGO_APP_PASSWORD
if (!password) throw new Error('MONGO_APP_PASSWORD is missing')
db.getSiblingDB('welambot').createUser({ user: 'welambot', pwd: password, roles: [{ role: 'readWrite', db: 'welambot' }] })
