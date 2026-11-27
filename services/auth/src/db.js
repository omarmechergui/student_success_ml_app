import { MongoClient } from "mongodb";

export const USERS_COLLECTION = "users";
export const REFRESH_TOKENS_COLLECTION = "refresh_tokens";

export class AuthDatabaseManager {
  constructor(config, { clientFactory = null, memoryDb = null } = {}) {
    this.config = config;
    this._clientFactory = clientFactory || ((uri, opts) => new MongoClient(uri, opts));
    this._client = null;
    this._db = memoryDb;
    this._connected = Boolean(memoryDb);
    this._status = memoryDb ? "connected" : config.mongoUri ? "disconnected" : "unconfigured";
    this._message = memoryDb
      ? "Connected to isolated in-memory auth store."
      : config.mongoUri
      ? "Auth MongoDB not connected yet."
      : "MONGODB_URI is not configured for Auth Service.";
  }

  get connected() {
    return this._connected && Boolean(this._db);
  }

  async connect() {
    if (this._db && this._connected && !this.config.mongoUri) {
      return true;
    }
    if (!this.config.mongoUri) {
      this._connected = false;
      this._status = "unconfigured";
      this._message = "MONGODB_URI is not configured for Auth Service.";
      return false;
    }
    if (!/^mongodb(\+srv)?:\/\//.test(this.config.mongoUri)) {
      this._connected = false;
      this._status = "error";
      this._message = "Invalid MONGODB_URI scheme.";
      return false;
    }
    try {
      await this.close();
      this._client = this._clientFactory(this.config.mongoUri, {
        serverSelectionTimeoutMS: this.config.serverSelectionTimeoutMs,
        connectTimeoutMS: this.config.serverSelectionTimeoutMs,
      });
      await this._client.connect();
      await this._client.db("admin").command({ ping: 1 });
      this._db = this._client.db(this.config.databaseName);
      await this.ensureIndexes();
      this._connected = true;
      this._status = "connected";
      this._message = `Connected to MongoDB database '${this.config.databaseName}'.`;
      return true;
    } catch {
      this._connected = false;
      this._db = null;
      this._status = "error";
      this._message = "Unable to connect Auth Service to MongoDB.";
      return false;
    }
  }

  async ensureIndexes() {
    if (!this._db) return;
    const users = this._db.collection(USERS_COLLECTION);
    await users.createIndex({ user_id: 1 }, { unique: true, name: "ux_user_id" });
    await users.createIndex({ email: 1 }, { unique: true, name: "ux_email" });
    await users.createIndex({ role: 1 }, { name: "ix_role" });
    await users.createIndex({ status: 1 }, { name: "ix_status" });

    const tokens = this._db.collection(REFRESH_TOKENS_COLLECTION);
    await tokens.createIndex({ token_id: 1 }, { unique: true, name: "ux_token_id" });
    await tokens.createIndex({ token_hash: 1 }, { unique: true, name: "ux_token_hash" });
    await tokens.createIndex({ family_id: 1 }, { name: "ix_family_id" });
    await tokens.createIndex({ user_id: 1 }, { name: "ix_token_user_id" });
    await tokens.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0, name: "ttl_expires_at" });
  }

  users() {
    if (!this.connected) {
      throw new Error("Authentication database unavailable.");
    }
    return this._db.collection(USERS_COLLECTION);
  }

  refreshTokens() {
    if (!this.connected) {
      throw new Error("Authentication database unavailable.");
    }
    return this._db.collection(REFRESH_TOKENS_COLLECTION);
  }

  getStatus() {
    return {
      configured: Boolean(this.config.mongoUri || this._connected),
      connected: this.connected,
      status: this._status,
      database: this.config.databaseName,
      message: this._message,
    };
  }

  async close() {
    if (this._client && typeof this._client.close === "function") {
      await this._client.close();
    }
    this._client = null;
    if (this.config.mongoUri) {
      this._db = null;
      this._connected = false;
    }
  }
}

export function serializeUser(doc) {
  if (!doc) return null;
  return {
    user_id: String(doc.user_id),
    email: String(doc.email),
    display_name: String(doc.display_name || ""),
    role: String(doc.role),
    status: String(doc.status || "active"),
    created_at: doc.created_at instanceof Date ? doc.created_at.toISOString() : doc.created_at,
    last_login_at:
      doc.last_login_at instanceof Date ? doc.last_login_at.toISOString() : doc.last_login_at || null,
  };
}
