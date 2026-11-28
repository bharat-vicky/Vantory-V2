// Runs only inside the unpublished database network. Never logs credentials.
const admin = db.getSiblingDB("admin");
if (!admin.auth(process.env.MONGO_ROOT_USER, process.env.MONGO_ROOT_PASSWORD)) {
  throw new Error("MongoDB initialization authentication failed.");
}
try {
  rs.status();
} catch (error) {
  if (error.code !== 94) throw error;
  rs.initiate({_id: "rs0", members: [{_id: 0, host: "mongo:27017"}]});
}
let primary = false;
for (let attempt = 0; attempt < 90; attempt++) {
  if (admin.hello().isWritablePrimary) { primary = true; break; }
  sleep(1000);
}
if (!primary) throw new Error("MongoDB did not elect a primary.");
const app = db.getSiblingDB("vantory");
if (!app.getUser("vantory_app")) {
  app.createUser({user: "vantory_app", pwd: process.env.MONGO_APP_PASSWORD,
    roles: [{role: "readWrite", db: "vantory"}]});
}
if (!admin.getUser("vantory_backup")) {
  admin.createUser({user: "vantory_backup", pwd: process.env.MONGO_BACKUP_PASSWORD,
    roles: [{role: "backup", db: "admin"}]});
}
print("MongoDB replica set and service accounts are ready.");
