import { Badge } from "@/components/ui/panel";
import { FULFILMENTS, PAYMENTS, type Fulfilment, type Payment } from "@/lib/orders";

export const PaymentBadge = ({ value }: { value: Payment }) => <Badge tone={PAYMENTS[value].tone} className="whitespace-nowrap">{PAYMENTS[value].label}</Badge>;
export const FulfilmentBadge = ({ value }: { value: Fulfilment }) => <Badge tone={FULFILMENTS[value].tone} className="whitespace-nowrap">{FULFILMENTS[value].label}</Badge>;
