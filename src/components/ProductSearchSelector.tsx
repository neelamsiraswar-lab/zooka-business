import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Package,
  ChevronDown,
  Check,
  X,
  Plus,
  Hash,
  Tag,
  AlertTriangle,
} from 'lucide-react';
import { InventoryItem } from '../types';

export interface ProductSearchSelectorProps {
  inventory: InventoryItem[];
  voucherType: 'sales' | 'purchase';
  selectedItemId?: string | number | null;
  onSelectProduct: (item: InventoryItem) => void;
  onClear?: () => void;
  onUseCustomName?: (customName: string) => void;
  /** 'row' = per-row selector dropdown; 'quick-add' = compact header bar to search & append items */
  mode?: 'row' | 'quick-add';
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

const formatINR = (val: string | number | undefined): string => {
  const num = typeof val === 'string' ? parseFloat(val) : Number(val);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
};

export const ProductSearchSelector: React.FC<ProductSearchSelectorProps> = ({
  inventory,
  voucherType,
  selectedItemId,
  onSelectProduct,
  onClear,
  onUseCustomName,
  mode = 'row',
  placeholder,
  className = '',
  disabled = false,
}) => {
  const isSales = voucherType === 'sales';
  const isQuickAdd = mode === 'quick-add';

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedItem = useMemo(() => {
    if (!selectedItemId && selectedItemId !== 0) return null;
    return inventory.find((i) => String(i.id) === String(selectedItemId)) || null;
  }, [inventory, selectedItemId]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return inventory;
    const tokens = q.split(/\s+/).filter(Boolean);
    return inventory.filter((item) => {
      const haystack = [
        item.name || '',
        item.sku || '',
        item.hsnCode || '',
        item.category || '',
        item.description || '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [inventory, searchQuery]);

  const updatePosition = useCallback(() => {
    const anchor = triggerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const preferredHeight = 320;
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, isQuickAdd ? 360 : 340);
    const maxWidth = Math.min(480, viewportW - 24);
    const width = Math.min(Math.max(rect.width, minWidth), maxWidth);

    let left = rect.left;
    if (left + width > viewportW - 12) {
      left = Math.max(12, viewportW - width - 12);
    }

    const maxHeight = Math.min(
      preferredHeight,
      Math.max(180, openUpward ? spaceAbove - 6 : spaceBelow - 6)
    );

    const style: React.CSSProperties = {
      position: 'fixed',
      left,
      width,
      maxHeight,
      zIndex: 9999,
    };

    if (openUpward) {
      style.bottom = viewportH - rect.top + 6;
    } else {
      style.top = rect.bottom + 6;
    }

    setDropdownStyle(style);
  }, [isQuickAdd]);

  // Open/position/focus management
  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    setHighlightedIndex(0);
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);

    const handleReposition = (e: Event) => {
      if (dropdownRef.current && e.target instanceof Node && dropdownRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  // Close on click outside (handles portal cleanly)
  useEffect(() => {
    if (!isOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [isOpen]);

  // Keep highlighted option in view
  useEffect(() => {
    if (!isOpen) return;
    const el = itemRefs.current[highlightedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  const handleChoose = (item: InventoryItem) => {
    onSelectProduct(item);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleUseCustom = () => {
    const clean = searchQuery.trim();
    if (!clean || !onUseCustomName) return;
    onUseCustomName(clean);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setSearchQuery('');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredProducts.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredProducts.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredProducts.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + filteredProducts.length) % filteredProducts.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredProducts[highlightedIndex]) {
        handleChoose(filteredProducts[highlightedIndex]);
      } else if (onUseCustomName && searchQuery.trim()) {
        handleUseCustom();
      }
    }
  };

  const defaultPlaceholder = isQuickAdd
    ? 'Search & add product (name, SKU, HSN)...'
    : 'Search product by name, SKU, HSN...';

  const hasExactNameMatch =
    searchQuery.trim().length > 0 &&
    filteredProducts.some((p) => p.name.trim().toLowerCase() === searchQuery.trim().toLowerCase());

  const accentBorder = isSales ? 'focus-within:border-emerald-500 border-emerald-500/60' : 'focus-within:border-blue-500 border-blue-500/60';
  const accentText = isSales ? 'text-emerald-400' : 'text-blue-400';

  const dropdownPortal =
    isOpen &&
    typeof document !== 'undefined' &&
    createPortal(
      <div
        ref={dropdownRef}
        style={dropdownStyle}
        onKeyDown={handleKeyDown}
        className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Sticky Search Input */}
        <div className="p-2 border-b border-slate-800 bg-slate-950/90 shrink-0">
          <div className="relative flex items-center">
            <Search className={`w-3.5 h-3.5 absolute left-2.5 ${accentText}`} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Type product name, SKU, HSN, or category..."
              className="w-full pl-8 pr-7 py-1.5 bg-slate-900 border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-slate-400 hover:text-white cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between px-1 pt-1.5 text-[10px] text-slate-500">
            <span>
              {filteredProducts.length} of {inventory.length} product{inventory.length === 1 ? '' : 's'}
            </span>
            <span>{isSales ? 'Showing Selling Price' : 'Showing Purchase Price'}</span>
          </div>
        </div>

        {/* Results List */}
        <div className="overflow-y-auto flex-1 p-1.5 space-y-1">
          {filteredProducts.length === 0 ? (
            <div className="py-6 px-3 text-center space-y-1">
              <Package className="w-6 h-6 text-slate-600 mx-auto" />
              <p className="text-xs font-medium text-slate-400">
                {inventory.length === 0
                  ? 'No products in stock inventory yet.'
                  : `No products match "${searchQuery.trim()}".`}
              </p>
              {onUseCustomName && searchQuery.trim() && (
                <button
                  type="button"
                  onClick={handleUseCustom}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Use "{searchQuery.trim()}" as custom item</span>
                </button>
              )}
            </div>
          ) : (
            filteredProducts.map((item, idx) => {
              const isHighlighted = idx === highlightedIndex;
              const isSelected = selectedItem && String(selectedItem.id) === String(item.id);
              const stockQty = parseFloat(item.currentStock) || 0;
              const minAlert = parseFloat(item.minStockAlert) || 0;
              const isOutOfStock = stockQty <= 0;
              const isLowStock = !isOutOfStock && minAlert > 0 && stockQty <= minAlert;
              const price = isSales ? item.sellingPrice : item.purchasePrice;

              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleChoose(item)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition cursor-pointer flex items-start justify-between gap-2 border ${
                    isHighlighted
                      ? isSales
                        ? 'bg-emerald-500/15 border-emerald-500/40'
                        : 'bg-blue-500/15 border-blue-500/40'
                      : isSelected
                      ? 'bg-slate-800/90 border-slate-700'
                      : 'bg-transparent border-transparent hover:bg-slate-800/60'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-white truncate max-w-[230px]">
                        {item.name}
                      </span>
                      {isSelected && <Check className={`w-3.5 h-3.5 shrink-0 ${accentText}`} />}
                      {item.sku && (
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                          {item.sku}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-400">
                      {item.hsnCode && (
                        <span className="inline-flex items-center gap-0.5 font-mono text-slate-300">
                          <Hash className="w-2.5 h-2.5 text-slate-500" />
                          {item.hsnCode}
                        </span>
                      )}
                      {item.category && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-slate-800/80 text-slate-300 truncate max-w-[140px]">
                          <Tag className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                          <span className="truncate">{item.category}</span>
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded font-semibold ${
                          isOutOfStock
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : isLowStock
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                        }`}
                      >
                        {isOutOfStock && <AlertTriangle className="w-2.5 h-2.5" />}
                        <span>
                          Stock: {stockQty} {item.unit || 'PCS'}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className={`text-xs font-bold font-mono ${isSales ? 'text-emerald-400' : 'text-blue-400'}`}>
                      {formatINR(price)}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      GST {parseFloat(item.gstRate) || 0}%
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Custom Item Action Footer */}
        {onUseCustomName && searchQuery.trim() && !hasExactNameMatch && filteredProducts.length > 0 && (
          <div className="p-1.5 border-t border-slate-800 bg-slate-950/90 shrink-0">
            <button
              type="button"
              onClick={handleUseCustom}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-emerald-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Use "{searchQuery.trim()}" as custom item</span>
            </button>
          </div>
        )}
      </div>,
      document.body
    );

  if (isQuickAdd) {
    return (
      <div ref={triggerRef} className={`relative ${className}`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setIsOpen((v) => !v)}
          onKeyDown={handleKeyDown}
          className={`w-full sm:w-64 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border text-xs transition cursor-pointer disabled:opacity-50 ${
            isOpen ? accentBorder : 'border-slate-700 hover:border-slate-600'
          }`}
        >
          <Search className={`w-3.5 h-3.5 shrink-0 ${accentText}`} />
          <span className="text-slate-400 truncate flex-1 text-left">
            {placeholder || defaultPlaceholder}
          </span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 font-mono shrink-0">
            {inventory.length}
          </span>
        </button>
        {dropdownPortal}
      </div>
    );
  }

  return (
    <div ref={triggerRef} className={`relative ${className}`}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setIsOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center gap-1.5 bg-slate-900 border rounded-lg px-2 py-1.5 text-xs transition cursor-pointer ${
          disabled ? 'opacity-50 cursor-not-allowed border-slate-800' : isOpen ? accentBorder : 'border-slate-800 hover:border-slate-700'
        }`}
      >
        <Search className={`w-3.5 h-3.5 shrink-0 ${selectedItem ? accentText : 'text-slate-500'}`} />
        <span
          className={`truncate flex-1 text-left ${
            selectedItem ? 'text-white font-medium' : 'text-slate-400'
          }`}
        >
          {selectedItem
            ? `${selectedItem.name} (${parseFloat(selectedItem.currentStock) || 0} ${selectedItem.unit || 'PCS'})`
            : placeholder || defaultPlaceholder}
        </span>
        {selectedItem && onClear && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            className="p-0.5 text-slate-400 hover:text-white rounded transition cursor-pointer"
            title="Clear selected stock item"
          >
            <X className="w-3 h-3" />
          </button>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-500 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </div>
      {dropdownPortal}
    </div>
  );
};
