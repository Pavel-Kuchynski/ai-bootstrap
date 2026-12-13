#!/usr/bin/env node
// Check a draft without invoking the hook, logging an event or consuming a submission retry.
import { validateArtifact } from './lib/subagents.mjs';
import { findRoot } from './lib/ticket.mjs';

const [stage, ticket, ...extra] = process.argv.slice(2);
try {
  if (!['discovery', 'preflight'].includes(stage) || !/^\d+$/.test(ticket) || extra.length) {
    throw new Error('Usage: node .ai-bootstrap/hooks/validate.mjs <discovery|preflight> <TICKET>');
  }
  const root = findRoot(process.cwd());
  if (!root) throw new Error('Run inside a repository with a .sdlc/ directory.');
  const problems = await validateArtifact(root, ticket, stage);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Ticket ${ticket} ${stage} artifact is consistent.`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
