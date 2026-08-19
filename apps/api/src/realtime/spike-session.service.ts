import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export type SpikeSession = {
  id: string;
  ownerSubject: string;
  status: 'active' | 'ended';
  createdAt: Date;
  endedAt?: Date;
  events: Array<{ id: string; proof: string; createdAt: Date }>;
};

@Injectable()
export class SpikeSessionService {
  private readonly sessions = new Map<string, SpikeSession>();

  create(ownerSubject: string): SpikeSession {
    const session: SpikeSession = {
      id: randomUUID(),
      ownerSubject,
      status: 'active',
      createdAt: new Date(),
      events: [],
    };
    this.sessions.set(session.id, session);
    return session;
  }

  recordEvent(
    sessionId: string,
    ownerSubject: string,
    event: { id: string; proof: string },
  ): 'recorded' | 'duplicate' | 'not_found' | 'ended' {
    const session = this.ownedSession(sessionId, ownerSubject);
    if (!session) return 'not_found';
    if (session.status === 'ended') return 'ended';
    if (session.events.some((existing) => existing.id === event.id)) {
      return 'duplicate';
    }
    session.events.push({ ...event, createdAt: new Date() });
    return 'recorded';
  }

  end(sessionId: string, ownerSubject: string): SpikeSession | null {
    const session = this.ownedSession(sessionId, ownerSubject);
    if (!session) return null;
    if (session.status !== 'ended') {
      session.status = 'ended';
      session.endedAt = new Date();
    }
    return session;
  }

  private ownedSession(
    sessionId: string,
    ownerSubject: string,
  ): SpikeSession | null {
    const session = this.sessions.get(sessionId);
    return session?.ownerSubject === ownerSubject ? session : null;
  }
}
