import { Badge } from "@/components/ui/panel";
import { FULFILMENTS, PAYMENTS, type Fulfilment, type Payment } from "@/lib/orders";

export const PaymentBadge = ({ value }: { value: Payment }) => <Badge tone={PAYMENTS[value].tone} dot>{PAYMENTS[value].label}</Badge>;
export const FulfilmentBadge = ({ value, held }: { value: Fulfilment; held?: boolean }) => held ? <Badge tone="warn" dot>On hold</Badge> : <Badge tone={FULFILMENTS[value].tone} dot>{FULFILMENTS[value].label}</Badge>;
