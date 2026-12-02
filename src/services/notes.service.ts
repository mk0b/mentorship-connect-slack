import { prisma } from "../db/client";

export function createNote(input: {
  matchId: string;
  authorSlackId: string;
  agendaTopics: string;
  takeaways: string;
  actionItems: string;
  /** Links, videos, books — one per line (see lib/resources). */
  resources?: string | null;
}) {
  return prisma.sessionNote.create({ data: input });
}

export function listNotes(matchIds: string[], take = 15) {
  return prisma.sessionNote.findMany({
    where: { matchId: { in: matchIds } },
    orderBy: { createdAt: "desc" },
    take,
    include: { match: { include: { mentor: true, mentee: true } } },
  });
}

export type NoteWithMatch = Awaited<ReturnType<typeof listNotes>>[number];
