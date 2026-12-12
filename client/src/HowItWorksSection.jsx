import React, { useState } from 'react';
import {
  FolderPlus,
  Receipt,
  Scale,
  QrCode,
  ArrowDown,
  ArrowRight,
  Plus,
  Sparkles,
  CheckCircle2
} from 'lucide-react';

const USER_STEPS = [
  {
    step: '01',
    badge: 'START HERE',
    title: 'Create a Group & Invite Friends',
    summary: 'Start a group for your trip, flatmates, or event and add members by their SettleWise email.',
    details: [
      'Click "Create first group" and pick a name and icon',
      'Open the Groups tab to add friends as Member or Viewer',
      'Switch between Personal and Team workspaces anytime from the top switcher'
    ],
    metric: 'Step 1 of 4',
    icon: FolderPlus
  },
  {
    step: '02',
    badge: 'ADD OR SCAN BILLS',
    title: 'Log Expenses or Scan a Receipt',
    summary: 'Enter bills manually or upload a receipt photo to extract items, tax, and totals automatically.',
    details: [
      'Split equally, by exact rupee amounts, percentages, or per dish',
      'Assign shared dishes to specific people and auto-split GST & delivery',
      'Edit or delete mistaken entries with full history tracking'
    ],
    metric: 'Step 2 of 4',
    icon: Receipt
  },
  {
    step: '03',
    badge: 'TRACK BALANCES',
    title: 'See Who Paid vs. Fair Share',
    summary: 'Overview charts automatically calculate every member’s net balance in real time.',
    details: [
      'Filter expenses by category using the interactive donut chart',
      'Compare total paid against fair share for every member',
      'Download a complete CSV statement for your group anytime'
    ],
    metric: 'Step 3 of 4',
    icon: Scale
  },
  {
    step: '04',
    badge: 'ONE-TAP PAYOUT',
    title: 'Settle Up via UPI QR',
    summary: 'SettleWise calculates the fewest transfers needed and generates scannable UPI QR codes.',
    details: [
      'Save your UPI ID on the Settlements tab to receive payouts',
      'Tap UPI next to any transfer to scan a QR code or open GPay / PhonePe',
      'Mark transfers as Settled to clear balances automatically'
    ],
    metric: 'Step 4 of 4',
    icon: QrCode
  }
];

export default function HowItWorksSection({ onCreateGroup }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = USER_STEPS[activeIndex];

  return (
    <section className="hiw-wrapper">
      <div className="panel hiw-hero">
        <div>
          <span className="eyebrow">QUICK START GUIDE · HOW IT WORKS</span>
          <h2>New workspace? Follow these 4 steps to split your first bill</h2>
          <p className="muted">
            Tap each step below to see how you and your group move from adding bills to settling via UPI.
          </p>
        </div>
        {onCreateGroup && (
          <button type="button" className="primary-btn" onClick={onCreateGroup}>
            <Plus size={16} /> Create first group
          </button>
        )}
      </div>

      <div className="hiw-pipeline" role="tablist" aria-label="How to use SettleWise">
        {USER_STEPS.map((stage, idx) => {
          const Icon = stage.icon;
          const isActive = idx === activeIndex;
          return (
            <React.Fragment key={stage.step}>
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`hiw-node ${isActive ? 'active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              >
                <div className="hiw-node-top">
                  <span className="hiw-step-pill">STEP {stage.step}</span>
                  <span className="hiw-metric-tag">{stage.metric}</span>
                </div>
                <div className="hiw-node-main">
                  <div className="hiw-node-icon">
                    <Icon size={18} />
                  </div>
                  <div className="hiw-node-copy">
                    <b>{stage.title}</b>
                    <small>{stage.badge}</small>
                  </div>
                </div>
              </button>

              {idx < USER_STEPS.length - 1 && (
                <div className="hiw-connector" aria-hidden="true">
                  <ArrowRight size={15} className="hiw-arrow-desktop" />
                  <ArrowDown size={15} className="hiw-arrow-mobile" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <div key={current.step} className="panel hiw-detail-card">
        <div className="hiw-detail-head">
          <div>
            <span className="why-tag">{current.badge}</span>
            <h3>
              {current.step}. {current.title}
            </h3>
            <p className="muted">{current.summary}</p>
          </div>
          <div className="hiw-step-dots">
            {USER_STEPS.map((s, i) => (
              <button
                key={s.step}
                type="button"
                aria-label={`Go to step ${s.step}`}
                className={`hiw-dot ${i === activeIndex ? 'active' : ''}`}
                onClick={() => setActiveIndex(i)}
              />
            ))}
          </div>
        </div>

        <div className="hiw-checklist">
          {current.details.map(point => (
            <div key={point} className="hiw-check-item">
              <CheckCircle2 size={16} />
              <span>{point}</span>
            </div>
          ))}
        </div>

        <div className="hiw-detail-footer">
          <span className="muted">
            <Sparkles size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            Step {activeIndex + 1} of {USER_STEPS.length}
          </span>
          <div className="inline-actions">
            <button
              type="button"
              className="subtle-button"
              onClick={() => setActiveIndex(prev => (prev === 0 ? USER_STEPS.length - 1 : prev - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="primary-btn"
              onClick={() => setActiveIndex(prev => (prev + 1) % USER_STEPS.length)}
            >
              Next step
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}