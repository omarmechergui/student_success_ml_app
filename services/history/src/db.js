import { MongoClient } from "mongodb";

export const PREDICTION_HISTORY_COLLECTION = "prediction_history";

export class HistoryDatabaseManager {
  constructor(config, { clientFactory = null, memoryDb = null } = {}) {
    if (config.nodeEnv === "production" && memoryDb) {
      throw new Error("Security configuration error: In-memory database cannot be used in production.");
    }
    this.config = config;
    this._clientFactory = clientFactory || ((uri, opts) => new MongoClient(uri, opts));
    this._client = null;
    this._db = memoryDb;
    this._connected = Boolean(memoryDb);
    this._indexesReady = false;
    this._lastReconnectAttemptAt = 0;
    this._connectPromise = null;
    this._status = memoryDb ? "connected" : config.mongoUri ? "disconnected" : "unconfigured";
    this._message = memoryDb
      ? "Connected to isolated in-memory history store."
      : config.mongoUri
      ? "History MongoDB not connected yet."
      : "MONGODB_URI is not configured for History Service.";
  }

  get configured() {
    return Boolean(this.config.mongoUri || this._db);
  }

  get connected() {
    return this._connected && Boolean(this._db);
  }

  async connect() {
    if (this._db && this._connected && !this.config.mongoUri) {
      return true;
    }
    if (this._connectPromise) {
      return this._connectPromise;
    }
    this._connectPromise = (async () => {
      if (!this.config.mongoUri) {
        this._connected = false;
        this._indexesReady = false;
        this._status = "unconfigured";
        this._message = "MONGODB_URI is not configured for History Service.";
        return false;
      }
      if (!/^mongodb(\+srv)?:\/\//.test(this.config.mongoUri)) {
        this._connected = false;
        this._status = "error";
        this._message = "Invalid MONGODB_URI scheme.";
        return false;
      }
      this._lastReconnectAttemptAt = Date.now();
      try {
        await this.close();
        this._client = this._clientFactory(this.config.mongoUri, {
          serverSelectionTimeoutMS: this.config.serverSelectionTimeoutMs,
          connectTimeoutMS: this.config.serverSelectionTimeoutMs,
          socketTimeoutMS: 10000,
          maxPoolSize: 20,
          retryWrites: true,
          retryReads: true,
        });
        await this._client.connect();
        await this._client.db("admin").command({ ping: 1 });
        this._db = this._client.db(this.config.databaseName);
        if (!this._indexesReady) {
          await this.ensureIndexes();
        }
        this._connected = true;
        this._status = "connected";
        this._message = `Connected to MongoDB database '${this.config.databaseName}'.`;
        return true;
      } catch {
        this._connected = false;
        this._indexesReady = false;
        this._db = null;
        this._status = "error";
        this._message = "Unable to connect History Service to MongoDB.";
        return false;
      } finally {
        this._connectPromise = null;
      }
    })();
    return this._connectPromise;
  }

  async ensureIndexes() {
    if (!this._db) return;
    const col = this._db.collection(PREDICTION_HISTORY_COLLECTION);
    await col.createIndex({ prediction_id: 1 }, { unique: true, name: "ux_prediction_id" });
    await col.createIndex({ user_id: 1, created_at: -1 }, { name: "ix_user_created_at_desc" });
    await col.createIndex({ user_id: 1, mode: 1, created_at: -1 }, { name: "ix_user_mode_created_at" });
    await col.createIndex({ created_at: -1 }, { name: "ix_created_at_desc" });
    await col.createIndex({ mode: 1 }, { name: "ix_mode" });
    await col.createIndex({ model_name: 1 }, { name: "ix_model_name" });
    await col.createIndex({ predicted_class: 1 }, { name: "ix_predicted_class" });
    await col.createIndex({ owner_type: 1 }, { name: "ix_owner_type" });
    this._indexesReady = true;
  }

  collection() {
    if (!this.connected) {
      throw new Error(this._message);
    }
    return this._db.collection(PREDICTION_HISTORY_COLLECTION);
  }

  markUnavailable(reason = "History database operation failed.") {
    if (this.config.mongoUri) {
      this._connected = false;
    }
    this._status = "error";
    this._message = reason;
  }

  async ensureConnected({ cooldownMs = 2000 } = {}) {
    if (this.connected) return true;
    if (!this.config.mongoUri) return false;
    if (Date.now() - this._lastReconnectAttemptAt < cooldownMs) return false;
    return this.connect();
  }

  async getStatus({ reconnect = false } = {}) {
    if (reconnect && this.config.mongoUri && !this._connected) {
      await this.ensureConnected();
    } else if (this._client && this._connected) {
      try {
        await this._client.db("admin").command({ ping: 1 });
      } catch {
        this._connected = false;
        this._status = "error";
        this._message = "MongoDB ping failed during health check.";
      }
    }
    return {
      configured: this.configured,
      connected: this.connected,
      status: this._status,
      database: this.config.databaseName,
      indexes_ready: this._indexesReady,
      collection: PREDICTION_HISTORY_COLLECTION,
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
      this._indexesReady = false;
    }
  }
}

export async function backfillLegacyPredictions(dbManager) {
  if (!dbManager.connected) {
    throw new Error("History database must be connected before running legacy backfill.");
  }
  const res = await dbManager.collection().updateMany(
    { user_id: { $exists: false } },
    { $set: { user_id: null, owner_type: "legacy_unassigned" } }
  );
  return { modifiedCount: Number(res.modifiedCount || 0) };
}
