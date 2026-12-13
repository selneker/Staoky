import { describe, expect, it } from 'vitest';
import { normalizeSender, parseSms } from '../../src/integrations/sms/parser';

/** Bodies copied from real Orange Money and MVola notifications. */
const ORANGE =
  'Vous avez recu un transfert de 42000Ar venant du 0341234567 le 13/12/26 a 10:22. ' +
  'Nouveau Solde: 120000 Ar. Trans Id: PP261213.1022.1234. Raison: GT-7K4M2Q';

const MVOLA =
  '65 900 Ar recu de RAKOTO Jean 0349876543 le 13/12/26 a 10:24. ' +
  'Raison: GT-AB12CD. Solde: 68 299 Ar. Ref 1217721001';

describe('SMS parser', () => {
  it('normalises the sender to an operator', () => {
    expect(normalizeSender('OrangeMoney')).toBe('ORANGE_MONEY');
    expect(normalizeSender('Orange Money')).toBe('ORANGE_MONEY');
    expect(normalizeSender('MVola')).toBe('MVOLA');
    expect(normalizeSender('Unknown')).toBeNull();
  });

  it('parses an Orange Money transfer and its reference code', () => {
    const parsed = parseSms({ sender: 'OrangeMoney', message: ORANGE });
    expect(parsed.status).toBe('PARSED');
    expect(parsed.operator).toBe('ORANGE_MONEY');
    expect(parsed.amount).toBe('42000');
    expect(parsed.payerNumber).toBe('0341234567');
    expect(parsed.transactionRef).toBe('PP261213.1022.1234');
    expect(parsed.referenceCode).toBe('GT-7K4M2Q');
  });

  it('parses an MVola transfer (spaced amount, Ref field)', () => {
    const parsed = parseSms({ sender: 'MVola', message: MVOLA });
    expect(parsed.status).toBe('PARSED');
    expect(parsed.operator).toBe('MVOLA');
    expect(parsed.amount).toBe('65900');
    expect(parsed.payerNumber).toBe('0349876543');
    expect(parsed.transactionRef).toBe('1217721001');
    expect(parsed.referenceCode).toBe('GT-AB12CD');
  });

  it('ignores messages from unknown senders', () => {
    expect(parseSms({ sender: '12345', message: ORANGE }).status).toBe('IGNORED');
  });

  it('never guesses when a required marker is missing', () => {
    const noTransId = ORANGE.replace(/Trans Id: [^.]+\./, '');
    expect(parseSms({ sender: 'OrangeMoney', message: noTransId }).status).toBe('UNKNOWN');

    const noAmount = 'Vous avez recu un transfert venant du 0341234567. Trans Id: PP261213.1022.1234';
    expect(parseSms({ sender: 'OrangeMoney', message: noAmount }).status).toBe('UNKNOWN');
  });

  it('parses a reference code even when the rest is unreadable', () => {
    const parsed = parseSms({
      sender: 'OrangeMoney',
      message: 'Transfert recu... GT 7k4m2q',
    });
    expect(parsed.status).toBe('UNKNOWN');
    expect(parsed.referenceCode).toBe('GT-7K4M2Q');
  });
});
