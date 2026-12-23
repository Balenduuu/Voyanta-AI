import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import editorial from '../../editorial.json';
import kerala from '../../kerala.json';
import guides from '../../guide_photos.json';
import collection from '../../collection.json';
import { PlaceVisual } from './PlaceVisual';
export { illustrated } from '../lib/photography';
export function DishPhoto({
  imageUrl,
  name,
  source,
  large,
  position,
}: {
  name: string;
  imageUrl?: string;
  source: string;
  large?: boolean;
  position?: number;
}) {
  const photo = (
    {
      'Puttu and kadala curry': editorial.puttu,
      'Appam and mutton stew': editorial.appam,
      'Karimeen pollichathu': editorial.fish,
    } as Record<string, typeof editorial.fish>
  )[name];
  const match = source === 'Kerala Tourism' ? photo : undefined;
  return (
    <PlaceVisual
      title={name}
      category="dish"
      imageUrl={imageUrl || match?.src}
      position={position}
      className={large ? 'w-full h-72 rounded-xl' : 'w-full h-full'}
    />
  );
}
export function JourneyPhoto({ destination }: { destination: string }) {
  const key = destination.trim().toLowerCase();
  const image =
    kerala.destinations.find((d) => d.name.toLowerCase() === key)?.image_url ||
    Object.values(guides).find((g) => g.image_url === '/travel/' + key.replaceAll(' ', '-') + '-guide.jpg')
      ?.image_url;
  return (
    <PlaceVisual imageUrl={image} title={destination} category="destination" className="journey-photo" />
  );
}
export function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, toggle] = useState(false);
  const Icon = show ? EyeOff : Eye;
  return (
    <span className="secret">
      <input
        aria-label="Password"
        {...props}
        onBlur={(event) => {
          toggle(false);
          props.onBlur?.(event);
        }}
        type={show ? 'text' : 'password'}
      />
      <button
        type="button"
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => toggle(!show)}
      >
        <Icon size={17} />
      </button>
    </span>
  );
}
export function EditorialCredits() {
  return (
    <>
      <h3>Editorial photography</h3>
      <p>Photographs resized for the web and cropped to fit the layout.</p>
      {Object.values(collection).map((p) => (
        <p key={p.src}>
          <a className="link" href={p.source} target="_blank" rel="noreferrer">
            {p.title}
          </a>{' '}
          · {p.credit} / Wikimedia Commons ·{' '}
          <a className="underline" href={p.licenseUrl} target="_blank" rel="noreferrer">
            {p.license}
          </a>
        </p>
      ))}
      {Object.values(editorial).map((p) => (
        <p key={p.src}>
          <a className="link" href={p.source} target="_blank" rel="noreferrer">
            {p.title}
          </a>{' '}
          · {p.credit} ·{' '}
          <a
            className="underline"
            href={
              p.license === 'CC0'
                ? 'https://creativecommons.org/publicdomain/zero/1.0/'
                : 'https://creativecommons.org/licenses/' +
                  p.license.slice(3).toLowerCase().replace(' ', '/') +
                  '/'
            }
          >
            {p.license}
          </a>
        </p>
      ))}
    </>
  );
}
