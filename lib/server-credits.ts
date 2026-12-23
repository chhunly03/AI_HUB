import 'server-only';

export type CreditReservation = null;

/**
 * SparkTools AI currently has no paid plans or credit-based paywall.
 * Keep the existing reservation/refund interface so AI routes remain compatible.
 */
export async function reserveCreditForCurrentUser(): Promise<CreditReservation> {
  return null;
}

export async function refundCredit(_reservation: CreditReservation) {
  // No credits are reserved in the free-access configuration.
}
