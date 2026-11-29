<?php

namespace App\Support;

use DOMDocument;
use DOMElement;
use DOMNode;

/**
 * Sanitizes rich-text HTML fragments before storage or storefront rendering.
 *
 * Strips executable elements, inline event handlers, dangerous URI schemes,
 * and unsafe CSS expressions while preserving benign editorial formatting.
 */
class HtmlSanitizer
{
    private const BLOCKED_TAGS = [
        'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
        'applet', 'form', 'input', 'button', 'textarea', 'select', 'option',
        'meta', 'link', 'base', 'noscript', 'template', 'svg', 'math',
    ];

    private const ALLOWED_TAGS = [
        'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins',
        'sub', 'sup', 'small', 'mark', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code', 'hr',
        'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
        'caption', 'div', 'span', 'figure', 'figcaption',
    ];

    private const GLOBAL_ATTRS = ['class', 'title', 'dir', 'lang', 'style'];

    private const TAG_ATTRS = [
        'a' => ['href', 'target', 'rel'],
        'img' => ['src', 'alt', 'width', 'height', 'loading'],
        'td' => ['colspan', 'rowspan', 'align'],
        'th' => ['colspan', 'rowspan', 'align'],
    ];

    private const SAFE_STYLE_PROPERTIES = [
        'text-align', 'color', 'background-color', 'font-weight', 'font-style',
        'text-decoration', 'list-style-type',
        'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
        'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    ];

    public static function sanitize(?string $html): ?string
    {
        if ($html === null) {
            return null;
        }

        $trimmed = trim($html);
        if ($trimmed === '') {
            return $trimmed;
        }

        // Preserve plain-text values untouched when no markup tags exist.
        if (! preg_match('/<[a-z\/!?]/i', $trimmed)) {
            return $trimmed;
        }

        $previousUseErrors = libxml_use_internal_errors(true);

        try {
            $dom = new DOMDocument('1.0', 'UTF-8');
            $wrapped = '<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><div id="__sanitize_root__">'.$trimmed.'</div></body></html>';
            $dom->loadHTML($wrapped, LIBXML_NONET | LIBXML_COMPACT);

            $root = $dom->getElementById('__sanitize_root__');
            if (! $root) {
                return e(strip_tags($trimmed));
            }

            self::sanitizeChildren($root);

            $output = '';
            foreach ($root->childNodes as $child) {
                $output .= $dom->saveHTML($child);
            }

            return trim($output);
        } catch (\Throwable) {
            return e(strip_tags($trimmed));
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previousUseErrors);
        }
    }

    private static function sanitizeChildren(DOMNode $parent): void
    {
        $children = [];
        foreach ($parent->childNodes as $child) {
            $children[] = $child;
        }

        foreach ($children as $node) {
            if (! $node instanceof DOMElement) {
                if ($node->nodeType === XML_COMMENT_NODE) {
                    $parent->removeChild($node);
                }

                continue;
            }

            $tag = strtolower($node->tagName);

            if (in_array($tag, self::BLOCKED_TAGS, true)) {
                $parent->removeChild($node);

                continue;
            }

            self::sanitizeChildren($node);

            if (! in_array($tag, self::ALLOWED_TAGS, true)) {
                while ($node->firstChild) {
                    $parent->insertBefore($node->firstChild, $node);
                }
                $parent->removeChild($node);

                continue;
            }

            self::sanitizeAttributes($node, $tag);
        }
    }

    private static function sanitizeAttributes(DOMElement $element, string $tag): void
    {
        $allowed = array_merge(self::GLOBAL_ATTRS, self::TAG_ATTRS[$tag] ?? []);
        $toRemove = [];

        foreach ($element->attributes as $attr) {
            $name = strtolower($attr->name);
            if (str_starts_with($name, 'on') || ! in_array($name, $allowed, true)) {
                $toRemove[] = $attr->name;
            }
        }

        foreach ($toRemove as $name) {
            $element->removeAttribute($name);
        }

        if ($element->hasAttribute('style')) {
            $cleanStyle = self::sanitizeStyle($element->getAttribute('style'));
            if ($cleanStyle === '') {
                $element->removeAttribute('style');
            } else {
                $element->setAttribute('style', $cleanStyle);
            }
        }

        if ($tag === 'a' && $element->hasAttribute('href')) {
            $href = self::sanitizeUrl($element->getAttribute('href'), allowMailTel: true);
            if ($href === null) {
                $element->removeAttribute('href');
            } else {
                $element->setAttribute('href', $href);
            }

            if (strtolower($element->getAttribute('target')) === '_blank') {
                $element->setAttribute('rel', 'noopener noreferrer');
            }
        }

        if ($tag === 'img' && $element->hasAttribute('src')) {
            $src = self::sanitizeUrl($element->getAttribute('src'), allowDataImage: true);
            if ($src === null) {
                $element->parentNode?->removeChild($element);
            } else {
                $element->setAttribute('src', $src);
            }
        }
    }

    private static function sanitizeUrl(string $url, bool $allowMailTel = false, bool $allowDataImage = false): ?string
    {
        $value = trim(html_entity_decode($url, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($value === '') {
            return null;
        }

        $collapsed = preg_replace('/[\x00-\x20\x7f]+/', '', $value) ?? '';
        $lower = strtolower($collapsed);

        if (str_starts_with($value, '/') && ! str_starts_with($value, '//')) {
            return $value;
        }

        if (str_starts_with($value, '#')) {
            return $value;
        }

        if (preg_match('/^https?:\/\//i', $collapsed)) {
            return $value;
        }

        if ($allowMailTel && preg_match('/^(mailto|tel):/i', $collapsed)) {
            return $value;
        }

        if ($allowDataImage && preg_match('/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+\/=]+$/i', $collapsed)) {
            return $collapsed;
        }

        if (str_contains($lower, 'javascript:') || str_contains($lower, 'vbscript:') || str_contains($lower, 'data:')) {
            return null;
        }

        return null;
    }

    private static function sanitizeStyle(string $style): string
    {
        $lower = strtolower($style);
        if (str_contains($lower, 'url(') || str_contains($lower, 'expression(') || str_contains($lower, '@import') || str_contains($lower, 'javascript:')) {
            return '';
        }

        $safe = [];
        foreach (explode(';', $style) as $declaration) {
            if (! str_contains($declaration, ':')) {
                continue;
            }
            [$prop, $val] = explode(':', $declaration, 2);
            $prop = strtolower(trim($prop));
            $val = trim($val);

            if ($val === '' || ! in_array($prop, self::SAFE_STYLE_PROPERTIES, true)) {
                continue;
            }

            if (preg_match('/^[#a-z0-9\s.,()%_-]+$/i', $val)) {
                $safe[] = "{$prop}: {$val}";
            }
        }

        return implode('; ', $safe);
    }
}
