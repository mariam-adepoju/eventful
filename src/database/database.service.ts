import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { ConfigService } from '@nestjs/config';
import * as schema from './schema.js';

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;
  readonly db: NodePgDatabase<typeof schema>;

  constructor(config: ConfigService) {
    this.pool = new Pool({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
      max: 10, // Maximum number of connections in the pool
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
    });

    this.pool.on('error', (error) => {
      this.logger.error('Idle postgres connection error', error.stack);
    });

    this.db = drizzle({ client: this.pool, schema });
  }
  async onModuleInit() {
    try {
      await this.pool.query('SELECT 1'); // Test the connection
      this.logger.log('Database connection verified');
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }
  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
    this.logger.log('Database connection pool closed');
  }
}
