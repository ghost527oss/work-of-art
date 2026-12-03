// @node: F17.11
// The approval pop-up on Screen 5 (R10.2): when the run proposes a change for this area, the approve / reject card
// opens by itself in a pop-up window. Closing it without a choice only hides it; the side panel then offers a button to
// show it again. Approve and Reject go through the harness, as the old card did.
import { ProposalCard, type ProposalCardProps } from '../ProposalCard';
import { PopupWindow } from '../screen3/PopupWindow';

export const APPROVAL_TITLE = 'A change waits for your Approve';

export interface ApprovalPopupProps {
  proposal: ProposalCardProps['proposal'];
  onApprove(): void;
  onReject(): void;
  onClose(): void;
}

export function ApprovalPopup({ proposal, onApprove, onReject, onClose }: ApprovalPopupProps) {
  return (
    <PopupWindow title={APPROVAL_TITLE} icon="check" className="s5-approval" onClose={onClose}>
      <ProposalCard proposal={proposal} onApprove={onApprove} onReject={onReject} />
    </PopupWindow>
  );
}
