import type { GreetingProps } from './greeting.js';

/**
 * The empty state of a chat locked to one agent: its avatar, name, description and starter prompts.
 * A starter click puts its text in the composer.
 */
export function AgentHome({
  avatar,
  className,
  description,
  logo,
  name,
  onStarter,
  starters,
  userName: _userName,
  ...props
}: GreetingProps) {
  return (
    <div className={`fb-agent-home${className ? ` ${className}` : ''}`} {...props}>
      <div className="fb-agent-home__media">
        {avatar ? (
          <img src={avatar} alt="" className="fb-agent-home__avatar" />
        ) : (
          logo && <div className="fb-agent-home__logo">{logo}</div>
        )}
      </div>
      <h3 className="fb-agent-home__name">{name}</h3>
      {description ? <p className="fb-agent-home__description">{description}</p> : null}
      {starters?.length ? (
        <div className="fb-agent-home__starters">
          {starters.map((starter) => (
            <button
              key={starter}
              className="fb-agent-home__starter fb-slide-up-1"
              onClick={() => onStarter?.(starter)}
              type="button"
            >
              {starter}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
