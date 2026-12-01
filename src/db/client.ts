import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client";

// For Postgres later: swap this adapter for @prisma/adapter-pg and change the
// datasource provider in prisma/schema.prisma.
const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./prisma/dev.db" });

export const prisma = new PrismaClient({ adapter });
